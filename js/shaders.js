// Shader plumbing: layered height fog for every built-in material,
// wind / snow-accumulation injection, the sky dome and the pixel post pass.
import * as THREE from '../lib/three.module.js';

export const SUN_DIR = new THREE.Vector3(-0.32, 0.075, -1).normalize();

// Global uniforms shared by many materials (same object => updated once).
export const G = {
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector2(0.3, 0.1) },
  uGust: { value: 0 },
  uAccum: { value: 0 },
  uPlayer: { value: new THREE.Vector3(0, -1000, 0) },
  uStorm: { value: 1 },
  uAurora: { value: 0 },
  uNight: { value: 0 },
  uDay: { value: 0 },
};

// ---------------------------------------------------------------- fog
// Exponential fog whose density grows close to the ground (valley mist),
// tinted warm when looking toward the low sun.
// drawR: the draw distance. Past 60 % of it everything is pulled into the haze, all of it by drawR,
// so nothing is ever cut off in sight: things come out of the mist instead of appearing.
// (Materials with the NO_DRAW_FOG define, the ground, keep the plain fog.)
export const BAYER_GLSL = /* glsl */ `
float bayer4(vec2 fc){ vec2 a1 = floor(fc); vec2 a2 = floor(0.5 * a1);
  return fract(dot(a2, vec2(0.5, a2.y * 0.75))) * 0.25 + fract(dot(a1, vec2(0.5, a1.y * 0.75))); }`;
export function patchFogChunks(drawR = 560) {
  THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif`;
  THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = ( mvPosition.xyz - viewMatrix[3].xyz ) * mat3( viewMatrix );
#endif`;
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    vec3 fDir = normalize( vFogWorld - cameraPosition );
    float fLow = min( vFogWorld.y, cameraPosition.y );
    float hf = exp( - max( vFogWorld.y + 1.5, 0.0 ) * 0.11 );
    float fogFactor = 1.0 - exp( - fogDensity * vFogDepth * ( 0.45 + 1.55 * hf ) );
    fogFactor = clamp( fogFactor, 0.0, 1.0 );
    float sunAmt = pow( max( dot( fDir, vec3( ${SUN_DIR.x.toFixed(4)}, ${SUN_DIR.y.toFixed(4)}, ${SUN_DIR.z.toFixed(4)} ) ), 0.0 ), 6.0 );
    vec3 fCol = mix( fogColor, fogColor * vec3( 1.45, 1.12, 1.02 ), sunAmt * 0.7 );
    // slightly lighter toward the horizon / higher up
    fCol *= 1.0 + clamp( fDir.y, 0.0, 0.4 ) * 0.3;
    #ifndef NO_DRAW_FOG
      fogFactor = max( fogFactor, smoothstep( ${(drawR * 0.6).toFixed(1)}, ${drawR.toFixed(1)}, length( vFogWorld.xz - cameraPosition.xz ) ) );
    #endif
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    vec3 fCol = fogColor;
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fCol, fogFactor );
#endif`;
}

// ---------------------------------------------------------------- wind / snow
// amp: sway amplitude, accum: whether new snow gathers on upward faces over time.
export function addWind(material, { amp = 0.0015, accum = false, heightScale = 1, nearFade = false } = {}) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    shader.uniforms.uTime = G.uTime;
    shader.uniforms.uWind = G.uWind;
    shader.uniforms.uGust = G.uGust;
    shader.uniforms.uAccum = G.uAccum;
    shader.vertexShader = 'uniform float uTime;\nuniform vec2 uWind;\nuniform float uGust;\nuniform float uAccum;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
#include <begin_vertex>
{
  float hh = max( position.y * ${heightScale.toFixed(3)}, 0.0 );
  vec3 ip = vec3( 0.0 );
  #ifdef USE_INSTANCING
    ip = instanceMatrix[3].xyz;
  #endif
  float ph = ip.x * 0.21 + ip.z * 0.17;
  float sw = sin( uTime * 1.1 + ph + hh * 0.15 ) * 0.6 + sin( uTime * 2.3 + ph * 1.7 + position.x ) * 0.3;
  float g = 0.35 + uGust * 1.6;
  vec2 bend = ( uWind * 0.6 + vec2( sw, sw * 0.6 ) * g ) * hh * hh * ${amp.toFixed(5)};
  transformed.xz += bend;
}`);
    if (nearFade) {
      // screen-door dissolve of anything right in front of the lens (pixel-art friendly)
      shader.uniforms.uPlayer = G.uPlayer;
      shader.fragmentShader = 'uniform vec3 uPlayer;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', /* glsl */ `
#include <clipping_planes_fragment>
#ifdef USE_FOG
{
  float camD = length( vFogWorld - cameraPosition );
  float keep = smoothstep( 1.2, 3.8, camD );
  // see-through cone between the camera and the traveller
  vec3 ab = uPlayer - cameraPosition;
  float tt = dot( vFogWorld - cameraPosition, ab ) / max( dot( ab, ab ), 1e-3 );
  if ( tt > 0.0 && tt < 0.95 ) {
    float dSeg = length( vFogWorld - ( cameraPosition + ab * tt ) );
    // wider near the camera, narrowing toward the traveller: you always see him and the way ahead
    float rad = mix( 2.3, 1.1, tt );
    keep = min( keep, 0.06 + 0.94 * smoothstep( rad * 0.45, rad, dSeg ) );
  }
  vec2 a1 = floor( gl_FragCoord.xy );
  vec2 a2 = floor( 0.5 * a1 );
  float bt = fract( dot( a2, vec2( 0.5, a2.y * 0.75 ) ) ) * 0.25 + fract( dot( a1, vec2( 0.5, a1.y * 0.75 ) ) );
  if ( keep < 0.999 && keep <= bt ) discard;
}
#endif`);
    }
    if (accum) {
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', /* glsl */ `
#include <color_vertex>
#ifdef USE_COLOR
{
  float up = normal.y;
  float s = smoothstep( 0.82 - uAccum * 0.5, 1.0 - uAccum * 0.35, up ) * uAccum;
  vColor.rgb = mix( vColor.rgb, vec3( 0.86, 0.9, 0.96 ), clamp( s, 0.0, 0.85 ) );
}
#endif`);
    }
  };
  material.customProgramCacheKey = () => `wind${amp}_${accum}_${heightScale}_${nearFade}`;
  return material;
}

// Glints on the snow surface + subtle warm sheen toward the sun.
export function addSnowSparkle(material) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    shader.uniforms.uTime = G.uTime;
    shader.vertexShader = 'varying vec3 vSnowW;\n' + shader.vertexShader.replace('#include <fog_vertex>', /* glsl */ `
#include <fog_vertex>
vSnowW = ( mvPosition.xyz - viewMatrix[3].xyz ) * mat3( viewMatrix );`);
    shader.fragmentShader = 'uniform float uTime;\nvarying vec3 vSnowW;\nfloat hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
{
  vec3 vd = normalize( vSnowW - cameraPosition );
  vec2 cell = floor( vSnowW.xz * 7.0 );
  float h = hsh( cell );
  float tw = hsh( cell + floor( cameraPosition.xz * 3.0 + uTime * 0.7 ) );
  float dist = length( vSnowW - cameraPosition );
  float glint = step( 0.985, h ) * step( 0.6, tw ) * smoothstep( 40.0, 6.0, dist );
  outgoingLight += vec3( 0.55, 0.62, 0.75 ) * glint;
  float sheen = pow( max( dot( reflect( vd, vec3( 0.0, 1.0, 0.0 ) ), vec3( ${SUN_DIR.x.toFixed(4)}, ${SUN_DIR.y.toFixed(4)}, ${SUN_DIR.z.toFixed(4)} ) ), 0.0 ), 10.0 );
  outgoingLight += vec3( 0.16, 0.1, 0.1 ) * sheen;
}
#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'snowSparkle';
  return material;
}

// ---------------------------------------------------------------- sky
const NOISE_GLSL = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for(int i=0;i<5;i++){ s += a*vnoise(p); p = p*2.03 + vec2(13.7, 7.1); a *= 0.5; } return s; }
`;

export function createSkyMaterial(fogColor) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: G.uTime, uSunDir: { value: SUN_DIR }, uFog: { value: fogColor }, uStorm: G.uStorm, uAurora: G.uAurora, uNight: G.uNight, uDay: G.uDay },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uSunDir; uniform vec3 uFog;
      uniform float uStorm, uAurora, uNight, uDay;
      varying vec3 vDir;
      ${NOISE_GLSL}
      // northern lights: folded curtains with vertical rays, green at the
      // lower hem fading to violet at the top, slowly drifting and rippling
      vec3 aurora(vec3 d){
        float h = d.y;
        if (h < 0.0) return vec3(0.0);
        float az = atan(d.x, -d.z);
        vec3 acc = vec3(0.0);
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          float t = uTime * (0.035 + fi * 0.012);
          float a = az * (1.4 + fi * 0.35) + fi * 2.1;
          float base = 0.2 + fi * 0.09
            + sin(a * 1.7 + t * 2.0) * 0.045
            + sin(a * 3.9 - t * 3.1 + fi) * 0.022
            + (fbm(vec2(a * 1.2, t * 0.7 + fi * 3.0)) - 0.5) * 0.09;
          float above = h - base;
          float hem = smoothstep(-0.012, 0.01, above);
          float tall = 0.2 + fi * 0.06;
          float fall = exp(-max(above, 0.0) / tall * 2.2);
          float rays = fbm(vec2(a * 26.0 + sin(a * 4.0 + t * 3.0) * 1.5, t * 1.5));
          rays = 0.5 + 1.3 * smoothstep(0.3, 0.75, rays);
          float shimmer = 0.75 + 0.25 * sin(a * 9.0 + uTime * 0.6 + fi * 4.0);
          float spread = smoothstep(2.0, 0.7, abs(az + 0.2 - fi * 0.35)); // northern sky
          float k = hem * fall * rays * shimmer * spread;
          vec3 green = vec3(0.18, 1.0, 0.5);
          vec3 teal = vec3(0.30, 0.82, 0.80);
          vec3 violet = vec3(0.62, 0.42, 0.95);
          float up = clamp(above / tall, 0.0, 1.0);
          vec3 col = mix(green, teal, smoothstep(0.0, 0.45, up));
          col = mix(col, violet, smoothstep(0.35, 1.0, up));
          col += vec3(0.5, 1.0, 0.8) * exp(-abs(above) * 160.0) * 0.6; // bright hem line
          acc += col * k * (1.0 - fi * 0.22);
        }
        return acc;
      }
      vec3 toLin(vec3 c){ return pow(c, vec3(2.2)); }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        float sun = max(dot(d, uSunDir), 0.0);
        // dusk -> bright overcast day -> deep blue night
        vec3 zen = mix(vec3(0.45, 0.58, 0.68), vec3(0.56, 0.68, 0.79), uDay);
        vec3 hor = mix(vec3(0.70, 0.76, 0.80), vec3(0.80, 0.85, 0.88), uDay);
        zen = mix(zen, vec3(0.08, 0.12, 0.21), uNight * 0.95);
        hor = mix(hor, vec3(0.27, 0.34, 0.45), uNight * 0.9);
        vec3 col = mix(hor, zen, smoothstep(-0.02, 0.55, h));
        // pale pink / peach light leaking under the clouds near the low sun
        vec3 peach = vec3(0.93, 0.70, 0.62);
        col = mix(col, peach, pow(sun, 3.0) * smoothstep(0.45, 0.0, h) * 0.9 * (1.0 - uStorm) * (1.0 - uNight) * (1.0 - uDay * 0.75));
        // cloud deck
        vec2 uv = d.xz / (max(h, 0.0) + 0.16);
        uv = uv * 0.9 + vec2(uTime * 0.006, uTime * 0.0025);
        float c = fbm(uv * 0.9);
        float c2 = fbm(uv * 2.6 + 5.0);
        float clr = max(uAurora, uNight * 0.6);
        float dens = smoothstep(0.36 + clr * 0.32, 0.52 + clr * 0.32, c + (c2 - 0.5) * 0.3);
        dens = mix(dens, 1.0, uStorm);
        vec3 cloudDark = vec3(0.36, 0.45, 0.53);
        vec3 cloudLit = vec3(0.80, 0.86, 0.89);
        vec3 cloud = mix(cloudDark, cloudLit, smoothstep(0.42, 0.62, c2 + (c - 0.45)));
        // undersides catching the sunset
        cloud = mix(cloud, vec3(0.78, 0.62, 0.62), pow(sun, 3.0) * smoothstep(0.55, 0.85, c2) * 0.55 * smoothstep(0.35, 0.05, h) * (1.0 - uNight) * (1.0 - uDay * 0.7));
        float edge = smoothstep(0.40, 0.48, c) - smoothstep(0.48, 0.62, c);
        cloud += vec3(0.08, 0.07, 0.08) * edge * (0.5 + pow(sun, 2.0));
        cloud = mix(cloud, cloud * vec3(0.32, 0.38, 0.5), uNight * 0.85);
        cloud = mix(cloud, (vec3(0.55, 0.62, 0.70) + (c2 - 0.5) * 0.12) * (1.0 - uNight * 0.7), uStorm * 0.8);
        // aurora shines through the gaps between clouds
        // stars between the clouds
        vec2 sc = vec2(atan(d.x, d.z) * 180.0, d.y * 260.0);
        float star = step(0.9965, hash12(floor(sc))) * smoothstep(0.02, 0.2, h);
        star *= 0.6 + 0.4 * sin(uTime * (1.5 + hash12(floor(sc) + 3.0) * 3.0));
        col += vec3(0.8, 0.86, 1.0) * star * uNight * (1.0 - uStorm) * 0.9;
        vec3 au = aurora(d) * uAurora;
        col += au * (1.0 - dens * 0.8) * 1.5;
        col = mix(col, cloud, dens * smoothstep(-0.02, 0.10, h) * 0.95);
        col += au * dens * 0.25; // glow through thin cloud
        // horizon haze blends into the scene fog
        vec3 fogC = pow(uFog, vec3(1.0/2.2));
        fogC = mix(fogC, fogC * vec3(1.35, 1.1, 1.0), pow(sun, 6.0) * 0.7);
        col = mix(col, fogC, smoothstep(0.06 + uStorm * 0.6, -0.03, h));
        gl_FragColor = vec4(toLin(col), 1.0);
      }`,
  });
}

// ---------------------------------------------------------------- post
export const PALETTE = ['0b1120', '131d2e', '1b2a3f', '243750', '2e475f', '3a5770', '486a84', '587e98', '6c93ad', '83a8c0', '9dbcd1', 'b6cfe0', 'cde0ec', 'e2edf5', 'f4f8fb', '3f5560', '5b7280', '7a909c', '9fb2bc', '8f8c9c', 'b39fa6', 'd6b1a6', 'eac4ad', 'f3d9c0', '1f1714', '33241c', '4b3426', '674630', '84603f', '5a2416', 'a8471f', 'd9752f', 'f5a04c', 'ffc878', 'ffe7b5',
  // aurora
  '173a40', '1f5a56', '2a7f78', '3fae8c', '6fe0b0', 'b0f5d6', '6a5aa6', 'a88ad8'];
export function createPostMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      uRes: { value: new THREE.Vector2(320, 180) },
      uExposure: { value: 1.0 },
      uFade: { value: 0 },
      uLid: { value: 0 },
      uDaze: { value: 0 },
      uWarm: { value: 0 },
      uLevels: { value: 26 },
      uPal: { value: PALETTE.map((h) => new THREE.Vector3(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255)) },
      uPalMix: { value: 1 },
      uFrost: { value: 0 },
      uTime: G.uTime,
    },
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uExposure; uniform float uFade;
      uniform float uWarm; uniform float uLevels; uniform float uTime;
      uniform vec3 uPal[${PALETTE.length}]; uniform float uPalMix; uniform float uFrost; uniform float uLid; uniform float uDaze;
      varying vec2 vUv;
      ${NOISE_GLSL}
      float bayer(vec2 p){
        int x = int(mod(p.x, 4.0)); int y = int(mod(p.y, 4.0));
        int i = x + y * 4;
        float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
        for (int k = 0; k < 16; k++) if (k == i) return m[k] / 16.0;
        return 0.0;
      }
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
      void main(){
        vec2 px = floor(vUv * uRes);
        vec3 c = texture2D(tDiffuse, (px + 0.5) / uRes).rgb * uExposure;
        if (uDaze > 0.001) {
          // swimming double vision when half conscious
          vec2 o = vec2(sin(uTime * 0.9), cos(uTime * 0.7)) * uDaze * 5.0;
          c = mix(c, texture2D(tDiffuse, (floor(px + o) + 0.5) / uRes).rgb * uExposure, 0.45 * uDaze);
          c *= 1.0 - uDaze * 0.25;
        }
        c = aces(c);
        c = pow(c, vec3(1.0/2.2));
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        // gentle desaturation, cold shadows, faint warm highlights
        c = mix(vec3(l), c, 1.05 + uWarm * 0.1);
        c = mix(c, c * vec3(0.86, 0.95, 1.10), (1.0 - l) * 0.55 * (1.0 - uWarm));
        c = mix(c, c * vec3(1.12, 1.0, 0.86), uWarm * 0.6);
        c = c * 0.97 + vec3(0.012, 0.018, 0.034);
        // frost creeping in from the edges of the view when the traveller is freezing
        if (uFrost > 0.001) {
          vec2 fq = vUv - 0.5;
          vec2 fp = vUv * vec2(uRes.x / uRes.y, 1.0);
          float n = fbm(fp * 9.0) ;
          float n2 = fbm(fp * 26.0 + 3.0);
          // feathery ice: ridged noise along the radial direction
          float ang = atan(fq.y, fq.x);
          float feather = abs(sin(ang * 23.0 + n * 9.0)) * 0.5 + abs(sin(ang * 57.0 + n2 * 7.0)) * 0.25;
          float edge = length(fq * vec2(1.25, 1.6));
          float fr = smoothstep(0.95 - uFrost * 0.45, 1.02 - uFrost * 0.3, edge + (n - 0.5) * 0.35 + (n2 - 0.5) * 0.12 - feather * 0.06);
          c = mix(c, vec3(l), uFrost * 0.35);
          c = mix(c, vec3(0.80, 0.88, 0.96) + (n2 - 0.5) * 0.12, fr * 0.78);
        }
        // ordered dithering into a limited palette => visible pixel structure
        float b = bayer(px) - 0.47;
        // snap to the scene palette (picked from the reference painting)
        vec3 cd = c + b * 0.04;
        vec3 best = uPal[0]; float bd = 1e9;
        for (int i = 0; i < ${PALETTE.length}; i++) {
          vec3 d = (uPal[i] - cd) * vec3(1.0, 1.25, 0.85);
          float e = dot(d, d);
          if (e < bd) { bd = e; best = uPal[i]; }
        }
        c = mix(floor(c * uLevels + 0.5 + b * 0.85) / uLevels, best, uPalMix);
        vec2 q = vUv - 0.5;
        c *= 1.0 - dot(q, q) * 0.62;
        if (uLid > 0.001) {
          // eyelids closing from top and bottom along a gentle curve
          float d = abs(q.y) * 2.0 + q.x * q.x * 1.4 * uLid;
          float open = 1.2 - uLid * 1.25;
          c *= smoothstep(open, open - 0.22, d);
        }
        c *= uFade;
        gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
      }`,
  });
}

// ---------------------------------------------------------------- level-of-detail dissolve
// Instanced meshes may carry aFade = (inner radius, outer radius, inner band, outer band) per instance. Within the
// band of a boundary an instance is drawn through an ordered-dither screen, and the two levels on
// either side of it use complementary screens: the near tree dissolves pixel by pixel exactly where
// the far one appears, instead of one swapping for the other. A band of 0 (or no attribute): no fade there.
export const FADE_VERT_PARS = /* glsl */ `
attribute vec4 aFade;
uniform vec3 uPlayer;
varying vec2 vLodFade;`;
export const FADE_VERT = /* glsl */ `
vLodFade = vec2( 1.0, 0.0 );
#ifdef USE_INSTANCING
if ( aFade.z + aFade.w > 0.0 ) {
  vec3 ipw = ( modelMatrix * vec4( instanceMatrix[3].xyz, 1.0 ) ).xyz;
  float dd = length( ipw.xz - uPlayer.xz );
  vLodFade.x = aFade.z > 0.0 ? smoothstep( aFade.x - aFade.z, aFade.x, dd ) : 1.0;
  vLodFade.y = aFade.w > 0.0 ? smoothstep( aFade.y - aFade.w, aFade.y, dd ) : 0.0;
}
#endif`;
export const FADE_FRAG_PARS = /* glsl */ `
varying vec2 vLodFade;` + BAYER_GLSL;
export const FADE_FRAG = /* glsl */ `
{ float lb = bayer4( gl_FragCoord.xy + vec2( 1.0, 2.0 ) ); if ( lb >= vLodFade.x || lb < vLodFade.y ) discard; }`;
export function addLodFade(material) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    shader.uniforms.uPlayer = G.uPlayer;
    shader.vertexShader = FADE_VERT_PARS + '\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + FADE_VERT)
      // an instance wholly faded out is dropped before it is rasterised at all
      .replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_INSTANCING\nif (vLodFade.x <= 0.0 || vLodFade.y >= 1.0) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);\n#endif');
    shader.fragmentShader = FADE_FRAG_PARS + '\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + FADE_FRAG);
  };
  const key = material.customProgramCacheKey ? material.customProgramCacheKey.bind(material) : () => '';
  material.customProgramCacheKey = () => key() + '_lodfade';
  return material;
}

// ---------------------------------------------------------------- pixel clumps
// Camera-facing branch sprites, shaded through a hand-picked colour ramp with
// ordered dithering so every tree reads as painted pixel art.
export const RAMP = ['#0d1726', '#172739', '#22374f', '#30506b', '#4c6f8d', '#7f9fba', '#b9cfe0', '#e8f1f7'];
export function createClumpMaterial(atlas) {
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    tAtlas: { value: null },
    uRamp: { value: RAMP.map((h) => new THREE.Color(h)) },
    uKey: { value: new THREE.Vector3(-0.45, 0.62, -0.65).normalize() },
  }]);
  uniforms.tAtlas.value = atlas;
  Object.assign(uniforms, { uTime: G.uTime, uWind: G.uWind, uGust: G.uGust, uPlayer: G.uPlayer, uAccum: G.uAccum });
  return new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    vertexShader: /* glsl */ `
      attribute vec3 aCorner;
      attribute vec4 aClump;
      uniform float uTime, uGust;
      uniform vec2 uWind;
      uniform vec3 uKey;
      varying vec2 vUv;
      varying float vSnow, vLight, vVar;
      #include <fog_pars_vertex>
      attribute vec4 aFade;
      uniform vec3 uPlayer;
      varying vec2 vLodFade;
      void main(){
        vUv = aClump.xy; vSnow = aClump.z; vVar = aClump.w;
        mat4 im = mat4(1.0);
        #ifdef USE_INSTANCING
          im = instanceMatrix;
        #endif
        vec3 p = position;
        float hh = max(p.y, 0.0);
        float ph = im[3].x * 0.21 + im[3].z * 0.17;
        float sw = sin(uTime * 1.1 + ph + hh * 0.15) * 0.6 + sin(uTime * 2.3 + ph * 1.7 + p.x) * 0.3;
        p.xz += (uWind * 0.6 + vec2(sw, sw * 0.6) * (0.35 + uGust * 1.6)) * hh * hh * 0.0016;
        vec4 wc = modelMatrix * im * vec4(p, 1.0);
        float sc = length(im[0].xyz) * length(modelMatrix[0].xyz);
        vec4 mvPosition = viewMatrix * wc;
        // sprites sway a little on their own (needles in the wind)
        float flutter = sin(uTime * 3.0 + vVar * 30.0 + ph) * 0.03 * (0.3 + uGust);
        mvPosition.xy += aCorner.xy * vec2(0.5, 0.375) * aCorner.z * sc + vec2(flutter, 0.0) * aCorner.z;
        gl_Position = projectionMatrix * mvPosition;
        vec3 n = normalize(mat3(modelMatrix) * mat3(im) * normal);
        vLight = 0.7 + 0.32 * max(dot(n, uKey), 0.0) + 0.16 * n.y;
        ${FADE_VERT}
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tAtlas;
      uniform vec3 uRamp[8];
      uniform vec3 uPlayer;
      uniform float uAccum;
      varying vec2 vUv;
      varying float vSnow, vLight, vVar;
      ${FADE_FRAG_PARS}
      #include <fog_pars_fragment>
      float bay(vec2 fc){ vec2 a1 = floor(fc); vec2 a2 = floor(0.5 * a1);
        return fract(dot(a2, vec2(0.5, a2.y * 0.75))) * 0.25 + fract(dot(a1, vec2(0.5, a1.y * 0.75))); }
      void main(){
        vec4 t = texture2D(tAtlas, vUv);
        if (t.a < 0.5) discard;
        ${FADE_FRAG}
        float b = bay(gl_FragCoord.xy);
        #ifdef USE_FOG
        {
          float camD = length(vFogWorld - cameraPosition);
          float keep = smoothstep(1.2, 3.8, camD);
          vec3 ab = uPlayer - cameraPosition;
          float tt = dot(vFogWorld - cameraPosition, ab) / max(dot(ab, ab), 1e-3);
          if (tt > 0.0 && tt < 0.95) { float rad = mix(2.3, 1.1, tt); keep = min(keep, 0.06 + 0.94 * smoothstep(rad * 0.45, rad, length(vFogWorld - (cameraPosition + ab * tt)))); }
          if (keep < 0.999 && keep <= b) discard;
        }
        #endif
        float s = t.r;
        float snow = clamp(vSnow + uAccum * 0.4, 0.0, 1.0);
        if (s > 0.6) s = mix(0.4, s, snow);
        float v = clamp(s * vLight + (vVar - 0.5) * 0.07, 0.0, 1.0);
        float idx = clamp(floor(v * 7.0 + (b - 0.5) * 0.9 + 0.5), 0.0, 7.0);
        vec3 col = uRamp[int(idx)];
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
}
