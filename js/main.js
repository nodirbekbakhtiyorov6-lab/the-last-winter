// THE LAST WINTER — boot, renderer, game loop, player controller, camera.
import * as THREE from 'three';
import { G, SUN_DIR, patchFogChunks, createSkyMaterial, createPostMaterial } from './shaders.js?v=1796937818';
import { createTextures } from './textures.js?v=1796937818';
import { buildTerrain, terrainHeight, iceAt, openWaterAt, lakeDist, LAYOUT, PATH, WORLD, regionAt, REGION_NAMES, plainsMask } from './terrain.js?v=1796937818';
import { Lake } from './lake.js?v=1796937818';
import { buildForest } from './trees.js?v=1796937818';
import { GenPool } from './genpool.js?v=1796937818';
import { buildProps } from './props.js?v=1796937818';
import { buildSettlement } from './cabin.js?v=1796937818';
import { Physics } from './physics.js?v=1796937818';
import { Traveler } from './character.js?v=1796937818';
import { Cloak } from './cloth.js?v=1796937818';
import { DeepSnow } from './snow.js?v=1796937818';
import { Reindeer } from './reindeer.js?v=1796937818';
import { Wildlife } from './wildlife.js?v=1796937818';
import { Story, NOTES } from './story.js?v=1796937818';
import { CartoMap } from './map.js?v=1796937818';
import { CartoMap as WorldMap, SHEET as WSHEET } from './map.js?v=1796937818&sheet=world';
import { Combat } from './combat.js?v=1796937818';
import { Pack } from './pack.js?v=1796937818';
import { SaveGame } from './save.js?v=1796937818';
import { Quests } from './quests.js?v=1796937818';
import { Atmosphere } from './effects.js?v=1796937818';
import { buildWorld } from './world.js?v=1796937818';
import { Soundscape } from './audio.js?v=1796937818';
import { Input } from './input.js?v=1796937818';
import { clamp, damp, angleDiff, lerp, smoothstep } from './util.js?v=1796937818';


const $ = (id) => document.getElementById(id);
const ui = {
  title: $('title'), begin: $('begin'), loading: $('loading'), prompt: $('prompt'), toast: $('toast'),
  pause: $('pause'), note: $('note'), hint: $('hint'), touch: $('touch'), touchLayer: $('touchLayer'),
  stick: $('stick'), knob: $('knob'), btnJump: $('btnJump'), btnUse: $('btnUse'), btnRun: $('btnRun'), btnPause: $('btnPause'), btnView: $('btnView'), btnCrouch: $('btnCrouch'),
  resume: $('resume'), musicBtn: $('musicBtn'), pixelBtn: $('pixelBtn'), fps: $('fps'),
  bars: $('bars'), caption: $('caption'), skip: $('skip'), clock: $('clock'), pauseTime: $('pauseTime'),
};

// ------------------------------------------------------------------ quality
const params = new URLSearchParams(location.search);
// three tiers: phones (low), tablets such as the iPad (mid), computers (high).
// iPadOS presents itself as a Mac, so look for a touch screen on a "Mac" too.
const coarse = matchMedia('(pointer: coarse)').matches;
const isTablet = /iPad/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  || (coarse && Math.min(screen.width, screen.height) >= 700);
const isMobile = coarse || isTablet || /Android|iPhone/i.test(navigator.userAgent);
let savedQ = null; try { savedQ = localStorage.getItem('thelastwinter.quality'); } catch (e) { /* ignore */ }
const tier = params.get('q') || savedQ || (isTablet ? 'mid' : isMobile ? 'low' : 'high');
const low = tier === 'low';
const Q = tier === 'low' ? {
  lite: true, nseg: 200, shadows: false, treeCell: 5.2, detailRadius: 30, farCell: 14, rocks: 220, mounds: 220, grass: 900, meadowGrass: 900, shrubs: 220, fallenLogs: 20, stumps: 26, twigs: 240,
  snowNear: 1400, snowMid: 1800, snowFar: 1400, drift: 400, fogBanks: 16, footprints: 200, pixelTarget: 280, shadowMap: 1024, maxBoost: 1.2, slowFps: 26, refl: 0,
} : tier === 'mid' ? {
  lite: true, nseg: 240, shadows: true, treeCell: 4.6, detailRadius: 34, farCell: 11, rocks: 300, mounds: 280, grass: 1200, meadowGrass: 1300, shrubs: 300, fallenLogs: 28, stumps: 36, twigs: 320,
  snowNear: 2000, snowMid: 2800, snowFar: 2200, drift: 700, fogBanks: 22, footprints: 260, pixelTarget: 330, shadowMap: 1024, maxBoost: 1.2, slowFps: 28, refl: 0.4,
} : {
  lite: false, nseg: 400, shadows: true, treeCell: 3.6, detailRadius: 46, farCell: 7, rocks: 520, mounds: 480, grass: 2600, meadowGrass: 3200, shrubs: 600, fallenLogs: 42, stumps: 60, twigs: 600,
  snowNear: 3800, snowMid: 6000, snowFar: 4500, drift: 1300, fogBanks: 34, footprints: 400, pixelTarget: 300, shadowMap: 2048, maxBoost: 1.6, slowFps: 40, refl: 0.75,
};
// how far the world is drawn; the haze closes in fully before this, so nothing pops in or out
Q.drawR = tier === 'low' ? 330 : tier === 'mid' ? 420 : 560;
patchFogChunks(Q.drawR);
// world-generation workers: forest sectors and far ground tiles are grown off the main thread
const genPool = new GenPool({ type: 'init', nseg: Q.nseg, TS: 48 }, params.has('noworkers') ? 0 : undefined);

// ------------------------------------------------------------------ renderer
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = Q.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = true;

const scene = new THREE.Scene();
const FOG = new THREE.Color('#7489a2');
const FOG_CALM = FOG.clone(), FOG_STORM = new THREE.Color('#8496ac'), FOG_NIGHT = new THREE.Color('#4f6482');
const HEMI_SKY = new THREE.Color('#b4c6dc'), HEMI_AURORA = new THREE.Color('#9fd6c8');
const FOG_DAY = new THREE.Color('#8a9db3'), FOG_DARK = new THREE.Color('#25324a');
const HEMI_NIGHT = new THREE.Color('#7088bb'), GROUND = new THREE.Color('#405064'), GROUND_NIGHT = new THREE.Color('#1b2535');
const KEY_COL = new THREE.Color('#c8d4ea'), KEY_DAY = new THREE.Color('#e4eaf4'), KEY_MOON = new THREE.Color('#8ea6dc');
// time of day: one game hour passes in 75 real seconds; the story starts at dusk
const CLOCK = { h: 20.3, rate: 1 / 75, night: 0, day: 0 };
if (params.has('hour')) CLOCK.h = +params.get('hour');
function dayFactors(h) {
  const night = h >= 12 ? smoothstep(19.4, 21, h) : 1 - smoothstep(5.6, 7.6, h);
  const day = smoothstep(8.5, 11, h) * (1 - smoothstep(14.5, 17, h));
  return [night, day];
}
const fmtTime = (h) => { const m = Math.floor(((h % 24) + 24) % 24 * 60); return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
scene.fog = new THREE.FogExp2(FOG, 0.0078);
scene.background = FOG;

const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.08, 1500);

// lights: cold sky fill, a soft high key light for shadows, warm points from the settlement
const hemi = new THREE.HemisphereLight('#b4c6dc', '#405064', 1.8);
scene.add(hemi);
const key = new THREE.DirectionalLight('#c8d4ea', 0.9);
const keyDir = new THREE.Vector3(-0.45, 0.62, -0.65).normalize();
key.castShadow = Q.shadows;
key.shadow.mapSize.set(Q.shadowMap, Q.shadowMap);
const SC = 42;
Object.assign(key.shadow.camera, { left: -SC, right: SC, top: SC, bottom: -SC, near: 1, far: 220 });
key.shadow.bias = -0.0006;
key.shadow.normalBias = 0.04;
scene.add(key, key.target);
// faint warm rim from the sunset side
const rim = new THREE.DirectionalLight('#e8b7a4', 0.25);
rim.position.copy(SUN_DIR).multiplyScalar(100);
scene.add(rim);

const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), createSkyMaterial(FOG));
sky.renderOrder = -10;
sky.frustumCulled = false;
scene.add(sky);

// ------------------------------------------------------------------ world
const T = createTextures();
const physics = new Physics();
const forest = buildForest(T, Q, physics, genPool);
scene.add(forest.group);
const terrain = buildTerrain(T, forest.treeShade, Q.nseg, { loadR: tier === 'high' ? 320 : tier === 'mid' ? 270 : 230, pool: genPool });
terrain.prime({ x: LAYOUT.start.x, z: LAYOUT.start.z });
scene.add(terrain.group);
const lake = new Lake(!Q.refl, Q.refl);
scene.add(lake.group);
const deep = new DeepSnow(renderer, terrain, T, { low: tier !== 'high' });
scene.add(deep.mesh);
const settlement = buildSettlement(T, physics, Q);
scene.add(settlement.group);
for (const l of settlement.lights) l.light.castShadow = false;
const props = buildProps(T, physics, Q);
scene.add(props.group);
const atmo = new Atmosphere(scene, T, Q, settlement);

const hero = new Traveler(T);
scene.add(hero.root);
const deer = new Reindeer(T, physics, deep);
scene.add(deer.group);
// nobody's reindeer is here yet: it arrives with the stranger who saves you
function showDeer(on) {
  deer.group.visible = on;
  deer.colBody.enabled = deer.colSled.enabled = on;
  const i = settlement.interact.indexOf(deer.interact);
  if (on && i < 0) settlement.interact.push(deer.interact);
  if (!on && i >= 0) settlement.interact.splice(i, 1);
  const j = settlement.interact.indexOf(deer.sledInteract);
  if (on && j < 0) settlement.interact.push(deer.sledInteract);
  if (!on && j >= 0) settlement.interact.splice(j, 1);
}
showDeer(false);
const cloak = new Cloak(hero, hero.M.cloak);
scene.add(cloak.mesh);
// the traveller's body: how cold they are, how much snow has settled on them
const BODY = { cold: 0.3, snow: 0.35, snowRate: 0, breathT: 1, chatterT: 4, gustCD: 0, stagger: 0, warnedCold: false, wasCold: false, playT: 0 };

const audio = new Soundscape();
const wildlife = new Wildlife(scene, physics, deep, audio, { low: tier !== 'high' });
const combat = new Combat({ scene, physics, deep, audio, atmo, camera });
const saveGame = new SaveGame();
const story = new Story({ saveGame, scene, T, deep, settlement, physics, audio, camera, combat, toast: (t, d) => showToast(t, d), openNote: (id) => openNote(id), openMap: () => openMap(), get player() { return P.pos; },
  time: () => time, tut: (h) => setTut(h), warm: () => { warmth = 1; BODY.cold = Math.max(0, BODY.cold - 0.25); }, setTalking: (on, at) => setTalking(on, at) });
// what the creatures can sense of you: how much noise you make, and the trail of your scent
const SENSE = { noise: 0, crouch: 0, lantern: 0, trail: [], lastX: 1e9, lastZ: 1e9, pos: null };
// the frost wolves of the north, living in the world (see pack.js)
const pack = new Pack({
  combat, physics, audio, atmo, sense: SENSE, player: null,
  story: () => story, clock: () => CLOCK, weather: () => weather, time: () => time,
  heading: () => P.heading, driving: () => DRIVE.on, busy: () => state !== 'play' || story.talk || DRIVE.on,
  nearFire: () => settlement.fireDist(P.pos) < 9, combatHp: () => combat.hp, toast: (t, d) => showToast(t, d),
});
const cmap = new CartoMap();
const cmapW = new WorldMap();
// the border-country sheet while you are on it, the Crown's map of Eirn beyond
let onHomeSheet = true;
const homeSheet = (p) => { const m = onHomeSheet ? 0 : 25; return (onHomeSheet = p.x > -240 + 30 - m && p.x < 300 - 30 + m && p.z > -300 + 30 - m && p.z < 200 - 30 + m); };
const allMarks = () => [...story.mapMarks(), ...world.marks()];
// the wider world: places on the old roads, frozen rivers and lakes, the ground clutter of every region
const world = buildWorld({ T, physics, settlement, atmo, quality: Q, lake, scene, story, toast: (t, d) => showToast(t, d),
  discovered: (p) => { showToast(`Discovered: ${p.name}`, 4.5); audio.pencil?.(); },
  regionChanged: (r, name) => { if (state === 'play') showToast(name, 3.2); } });
scene.add(world.group);
// quests of the world (quests.js): a stage reached writes in the journal like a story entry
const quests = new Quests({
  saveGame,
  journal: () => { audio.pencil?.(); const tag = document.getElementById('jtag'); if (tag) { tag.classList.remove('on'); void tag.offsetWidth; tag.classList.add('on'); setTimeout(() => tag.classList.remove('on'), 3200); } },
});
pack.ctx.emit = (e, d) => quests.emit(e, d);
story.extraJournal = () => quests.journalHTML() + world.placesHTML();
{ const c0 = deep.clear.bind(deep); deep.clear = () => { c0(); wildlife.placed && wildlife.relayTracks(); story.restamp(); }; }
// the trail map follows the player: re-lay the story's old tracks when it moves
{ const r0 = deep.recenter.bind(deep); deep.recenter = (p) => { r0(p); story.restamp(); }; }
const input = new Input(canvas, ui);
if (input.isTouch) document.body.classList.add('touch');

// ------------------------------------------------------------------ post / pixelation
const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
const post = createPostMaterial();
post.uniforms.tDiffuse.value = rt.texture;
const postScene = new THREE.Scene();
const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const postQuad = new THREE.Mesh(tri, post);
postQuad.frustumCulled = false;
postScene.add(postQuad);
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

const PIXEL_MODES = [{ name: 'Fine', k: 0.72 }, { name: 'Normal', k: 1 }, { name: 'Chunky', k: 1.4 }];
let pixelMode = 1;
let pxScale = 3, ipW = 640, ipH = 360, dynBoost = 1;
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 3);
  const W = innerWidth * dpr, H = innerHeight * dpr;
  const target = Q.pixelTarget / PIXEL_MODES[pixelMode].k / dynBoost;
  const ps = Math.max(1, Math.round(Math.sqrt(W * H) / (target * 16 / 9 / Math.sqrt(16 / 9))));
  pxScale = ps;
  ipW = Math.ceil(W / ps); ipH = Math.ceil(H / ps);
  renderer.setSize(ipW, ipH, false);
  canvas.style.width = `${(ipW * ps) / dpr}px`;
  canvas.style.height = `${(ipH * ps) / dpr}px`;
  rt.setSize(ipW, ipH);
  post.uniforms.uRes.value.set(ipW, ipH);
  camera.aspect = ipW / ipH;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ player
const P = {
  pos: new THREE.Vector3(LAYOUT.start.x, 0, LAYOUT.start.z),
  vel: new THREE.Vector3(),
  vy: 0, grounded: true, heading: Math.PI, turnRate: 0, landVy: 0,
};
pack.ctx.player = P.pos;

P.pos.y = physics.groundHeight(P.pos.x, P.pos.z);
const CAM = { fp: false, fpPos: new THREE.Vector3(), yaw: 0.1, pitch: 0.06, dist: 5.4, curFrac: 1, sideFrac: 1, groundLift: 0, pos: new THREE.Vector3(), pivot: new THREE.Vector3(), shoulder: 1.05 };
CAM.pivot.copy(P.pos).add(new THREE.Vector3(0, 1.5, 0));

const WALK = 2.45, RUN = 5.3;
let state = 'loading';
let time = 0;
let musicOn = true;
let toastT = 0;
let warmth = 0;

// weather: the game opens in a blizzard; it passes, and the northern lights come out.
// Later, storms roll in now and then.
const tmpC = new THREE.Color();
const weather = { storm: 1, target: 1, hold: 1e9, aurora: 0, auroraOn: false, nextStorm: 200 + Math.random() * 120, rate: 1 / 35 };
const REGIONFOG = { k: 0 };
function updateWeather(dt) {
  if (state === 'play' || state === 'reading') CLOCK.h = (CLOCK.h + dt * CLOCK.rate) % 24;
  [CLOCK.night, CLOCK.day] = dayFactors(CLOCK.h);
  const night = CLOCK.night, day = CLOCK.day;
  G.uNight.value = night; G.uDay.value = day;
  if (state === 'play' || state === 'paused' || state === 'reading') {
    weather.hold -= dt;
    BODY.playT += dt;
    if (weather.startStorm && (settlement.nearHouse(P.pos) < 17 || BODY.playT > 100)) { weather.startStorm = false; weather.hold = 6; }
    if (weather.hold <= 0) {
      if (weather.target > 0.5) { weather.target = 0; weather.rate = 1 / 40; weather.hold = 1e9; }
    }
    if (weather.storm < 0.05 && weather.target === 0) {
      weather.nextStorm -= dt;
      if (weather.nextStorm <= 0) {
        weather.target = 0.85; weather.rate = 1 / 25; weather.hold = 50 + Math.random() * 40;
        weather.nextStorm = 220 + Math.random() * 160;
        showToast('The wind is rising again. Find shelter.', 5);
      }
    }
  }
  const d = weather.target - weather.storm;
  weather.storm += Math.sign(d) * Math.min(Math.abs(d), weather.rate * dt);
  weather.auroraOn = weather.storm < 0.3 && night > 0.45;
  if (weather.auroraOn && !weather.toldAurora && state === 'play') {
    weather.toldAurora = true;
    showToast('The storm has passed. Look up.', 6);
    if (audio.ready && musicOn) audio.musicPhrase();
  }
  weather.aurora = damp(weather.aurora, weather.auroraOn ? 1 : 0, 0.12, dt);
  const st = weather.storm;
  const au = weather.aurora * Math.pow(1 - st, 1.5);
  G.uStorm.value = st;
  G.uAurora.value = au;
  FOG.copy(FOG_CALM).lerp(FOG_DAY, day).lerp(FOG_DARK, night * 0.8);
  tmpC.copy(FOG_STORM).multiplyScalar(1 - night * 0.6);
  FOG.lerp(tmpC, st).lerp(FOG_NIGHT, au * 0.25);
  scene.fog.color.copy(FOG);
  // the air is clearer out on the open plains and up on the high ground: long views (calm weather only)
  REGIONFOG.k = damp(REGIONFOG.k, (plainsMask(P.pos.x, P.pos.z) * 0.22 + smoothstep(35, 140, P.pos.y) * 0.32) * (1 - st), 0.5, dt);
  scene.fog.density = (0.0078 - day * 0.0015) * (1 - REGIONFOG.k) + st * st * 0.031;
  hemi.color.copy(HEMI_SKY).lerp(HEMI_NIGHT, night * 0.8).lerp(HEMI_AURORA, au * 0.4);
  hemi.groundColor.copy(GROUND).lerp(GROUND_NIGHT, night * 0.8);
  hemi.intensity = 1.8 + day * 0.35 - night * 0.75;
  key.color.copy(KEY_COL).lerp(KEY_DAY, day).lerp(KEY_MOON, night);
  key.intensity = (0.9 + day * 0.35 - night * 0.45) * (1 - st * 0.55);
  rim.intensity = 0.25 * (1 - st) * (1 - night) * (1 - day * 0.5);
  for (const l of atmo.layers) {
    const u = l.material.uniforms;
    if (u.uAlpha.base == null) u.uAlpha.base = u.uAlpha.value;
    u.uDensity.value = 0.5 + st * 0.5;
    u.uAlpha.value = Math.min(1, u.uAlpha.base * (0.9 + st * 0.3));
  }
  atmo.sizeK = 1 + st * 0.3;
  atmo.drift.material.uniforms.uDensity.value = 0.55 + st * 0.45;
  atmo.stormLayer.material.uniforms.uDensity.value = Math.pow(st, 1.5);
}

// wind
const W = { angle: 0.6, gust: 0, gustTarget: 0, timer: 6, vec: new THREE.Vector2() };

function updateWind(dt) {
  W.angle += (Math.sin(time * 0.05) * 0.04 + (Math.random() - 0.5) * 0.02) * dt * 3;
  // the blizzard blows down the valley from the settlement, straight into your face
  W.angle += angleDiff(W.angle, 1.42) * weather.storm * dt * 0.7;
  W.timer -= dt;
  if (W.timer <= 0) {
    if (W.gustTarget > 0) { W.gustTarget = 0; W.timer = 7 + Math.random() * 12; }
    else {
      W.gustTarget = 0.5 + Math.random() * 0.5; W.timer = 2 + Math.random() * 3.5;
      W.angle += (Math.random() - 0.5) * 0.9; // gusts swing the snowfall
    }
  }
  W.gust = damp(W.gust, W.gustTarget, W.gustTarget > W.gust ? 1.4 : 0.6, dt);
  const st = weather.storm;
  if (st > 0.4 && W.gustTarget < 0.35 * st) W.gustTarget = 0.35 * st + Math.random() * 0.2;
  const sp = (0.55 + W.gust * 3.2) * (1 + st * 2.6);
  W.vec.set(Math.cos(W.angle) * sp, Math.sin(W.angle) * sp);
  G.uWind.value.copy(W.vec).multiplyScalar(0.6);
  if (G.uWind.value.length() > 3.2) G.uWind.value.setLength(3.2);
  G.uGust.value = W.gust;
}

// ------------------------------------------------------------------ UI helpers
function showToast(text, dur = 4) {
  ui.toast.textContent = text;
  ui.toast.classList.add('on');
  toastT = dur;
}
// ------------------------------------------------------------------ sleep
const SLEEP = { t: 0, fade: 1, woke: false };
function startSleep() {
  if (DRIVE.on) stopDrive();
  // at night you sleep until morning; in the daytime you only doze a while
  if (!story.canSleep()) { showToast('Not with that knocking.', 3.5); return; }
  SLEEP.night = CLOCK.h >= 18 || CLOCK.h < 5;
  SLEEP.knock = SLEEP.night && story.knockNightDue(settlement.indoorAt(P.pos));
  state = 'sleeping';
  SLEEP.t = 0; SLEEP.fade = 1; SLEEP.woke = false;
  input.enabled = false;
  ui.prompt.classList.remove('on');
  showToast(SLEEP.night ? 'You lie down. The fire ticks. Sleep comes quickly.' : 'You lie down for a while. The fire ticks.', 3);
}
function updateSleep(dt) {
  SLEEP.t += dt;
  SLEEP.fade = SLEEP.t < 2.2 ? Math.max(0, 1 - SLEEP.t / 1.8) : SLEEP.t < 4.6 ? 0 : Math.min(1, (SLEEP.t - 4.6) / 2.5);
  if (!SLEEP.woke && SLEEP.t > 2.6) {
    SLEEP.woke = true;
    const from = CLOCK.h;
    BODY.cold = 0; BODY.snow = 0; cloak.snow = 0; warmth = 1;
    if (SLEEP.knock) {
      // chapter II: woken in the small hours
      CLOCK.h = 2.2 + Math.random() * 0.2;
      Object.assign(weather, { storm: 0, target: 0, hold: 1e9, startStorm: false, aurora: 0, nextStorm: 400 + Math.random() * 160 });
      deep.clear();
      G.uAccum.value = 0.65;
      SLEEP.msg = null;
    } else if (SLEEP.night) {
      CLOCK.h = 7.4 + Math.random() * 0.3;
      Object.assign(weather, { storm: 0, target: 0, hold: 1e9, startStorm: false, aurora: 0, nextStorm: 260 + Math.random() * 160 });
      deep.clear();
      G.uAccum.value = 0.65;
      const slept = ((CLOCK.h - from) % 24 + 24) % 24;
      SLEEP.msg = `You wake at ${fmtTime(CLOCK.h)}, after ${Math.round(slept)} hours of sleep. Fresh snow fell in the night.`;
    } else {
      // a nap: two to three hours
      CLOCK.h = Math.min(from + 2 + Math.random(), 23.5);
      SLEEP.msg = `You doze until ${fmtTime(CLOCK.h)}.`;
    }
  }
  if (SLEEP.t > 5.2 && SLEEP.msg) { showToast(SLEEP.msg, 6); SLEEP.msg = null; }
  if (SLEEP.t > 7.2) {
    state = 'play'; input.enabled = true; SLEEP.fade = 1;
    if (SLEEP.knock) story.startKnockNight();
    else story.onMorning(SLEEP.night);
  }
}
// ------------------------------------------------------------------ collapse & rescue
// The first night: a little way into the blizzard the traveller's legs give out.
// Eyes close... bells, a lantern, a stranger leading a reindeer, the sled under
// you... dark again... and you wake in a bed by a fire.
const FAINT = { mode: 'cold', t: 0, done: false, walked: 0, warned: 0, lid: 0, daze: 0, fade: 1, wasFP: false, fired: new Set(), sledYaw: 0 };
const stranger = new Traveler(T, { stranger: true });
stranger.root.visible = false;
scene.add(stranger.root);
const strangerArgs = { speed: 0, grounded: true, vy: 0, turnRate: 0, gust: 0, time: 0, landVy: 0, wind: { x: 0, z: 0 }, struggle: 0.6, cold: 0, snow: 0.6 };
const sledCamL = new THREE.Vector3(), sledLookL = new THREE.Vector3(), faintV = new THREE.Vector3(), faintV2 = new THREE.Vector3();
function faintEvent(name, at, fn) { if (FAINT.t >= at && !FAINT.fired.has(name)) { FAINT.fired.add(name); fn(); } }

// called every play frame: counts the steps taken in the first storm
function checkFaint(dt, indoor) {
  if (FAINT.done || state !== 'play' || indoor || !weather.startStorm) return;
  FAINT.walked += Math.hypot(P.vel.x, P.vel.z) * dt;
  if (FAINT.walked > 7 && FAINT.warned < 1) { FAINT.warned = 1; showToast('The cold is in your bones now. Every step is heavier.', 4.5); }
  if (FAINT.walked > 14 && FAINT.warned < 2) { FAINT.warned = 2; showToast('Your legs stop listening. The world tilts...', 4); BODY.stagger += 0.8; }
  if (FAINT.walked > 10) BODY.cold = Math.max(BODY.cold, 0.65 + (FAINT.walked - 10) * 0.03);
  if (FAINT.walked > 20 || settlement.nearHouse(P.pos) < 21 || BODY.playT > 75) startFaint();
}
function startFaint(mode = 'cold') {
  state = 'faint';
  toastT = 0; ui.toast.classList.remove('on');
  FAINT.mode = mode;
  FAINT.splashT = 0;
  FAINT.done = true; FAINT.t = 0; FAINT.fired.clear();
  FAINT.lid = 0; FAINT.daze = 0; FAINT.fade = 1;
  FAINT.wasFP = CAM.fp;
  if (CAM.fp) { CAM.fp = false; hero.fp = false; camera.near = 0.08; camera.updateProjectionMatrix(); }
  FAINT.camYaw = P.heading + 1.75;
  FAINT.camFrom = camera.position.clone();
  input.enabled = false;
  ui.prompt.classList.remove('on');
  P.vel.set(0, 0, 0);
}

function updateFaint(dt) {
  const t = (FAINT.t += dt);
  const set = (lid, daze, fade) => { FAINT.lid = lid; FAINT.daze = daze; FAINT.fade = fade; };
  const ramp = (a, b, x) => clamp((x - a) / (b - a), 0, 1);
  if (t < 6.0) {
    // ---- 1: the collapse, seen from the side, low
    if (FAINT.mode === 'drown') { updateDrown(dt, t, set, ramp); return; }
    faintEvent('knees', 1.3, () => { audio.footstep('snow', 1.3); atmo.puff(P.pos, 0.8); });
    faintEvent('fall', 3.65, () => {
      audio.footstep('snow', 1.6); audio.footstep('snow', 1.0);
      faintV.set(Math.sin(P.heading) * 0.9, 0, Math.cos(P.heading) * 0.9).add(P.pos);
      atmo.puff(faintV, 1.8); deep.body(faintV, P.heading, 0.32);
    });
    hero.root.position.copy(P.pos); hero.root.position.y -= 0.14;
    hero.root.rotation.y = P.heading;
    hero.update(dt, bodyArgs({ speed: 0, grounded: true, vy: 0, turnRate: 0, gust: W.gust, time, landVy: 0, collapse: t + 0.001 }, false, 99, 0));
    const u = ease(ramp(0, 4.5, t));
    const yaw = FAINT.camYaw, r = lerp(3.4, 2.4, u);
    faintV.set(P.pos.x + Math.sin(yaw) * r, P.pos.y + lerp(1.5, 0.55, u), P.pos.z + Math.cos(yaw) * r);
    camera.position.lerpVectors(FAINT.camFrom, faintV, ease(ramp(0, 1.2, t)));
    hero.hips.getWorldPosition(faintV2);
    camera.lookAt(faintV2.x, lerp(faintV2.y + 0.4, faintV2.y + 0.05, u), faintV2.z);
    // eyes fall shut
    const lid = t < 3.7 ? 0.3 * ramp(2.4, 3.6, t) : t < 4.1 ? 0.3 + 0.3 * ramp(3.7, 4.1, t) : t < 4.4 ? 0.6 - 0.2 * ramp(4.1, 4.4, t) : 0.4 + 0.6 * ramp(4.4, 5.3, t);
    set(lid, ramp(1.0, 4.0, t) * 0.5, t < 5.3 ? 1 : 0);
    return;
  }
  if (t < 7.2) {
    // ---- black: move everyone into the sled scene
    set(1, 0.5, 0);
    faintEvent('sledSetup', 6.0, () => {
      // somewhere on the road between where we fell and the houses
      const k = 4, p0 = PATH[k], p1 = PATH[k + 2];
      const h = Math.atan2(p1[0] - p0[0], p1[1] - p0[1]);
      showDeer(true);
      deer.teleport(p0[0], p0[1], h);
      deer.scripted = { target: new THREE.Vector2(PATH[PATH.length - 1][0], PATH[PATH.length - 1][1]), speed: 0.85 };
      hero.root.visible = false; cloak.mesh.visible = false;
      stranger.root.visible = true;
      weather.storm = weather.target = FAINT.mode === 'drown' ? Math.max(weather.storm, 0.3) : 0.6; weather.hold = 1e9;
      FAINT.sledYaw = h;
    });
    placeStranger(dt);
    sledCamera(dt);
    return;
  }
  if (t < 16.5) {
    // ---- 2: half-awake on the sled
    placeStranger(dt);
    sledCamera(dt);
    faintEvent('bells', 7.4, () => audio.bell(0.7));
    faintEvent('snort', 10.5, () => audio.snort(0.6));
    // heavy lids: open a crack, drift, blink, give up
    let lid;
    if (t < 8.8) lid = 1 - 0.5 * ease(ramp(7.2, 8.8, t));
    else if (t < 10.8) lid = 0.5 - 0.06 * Math.sin((t - 8.8) * 2.2);
    else if (t < 11.5) lid = 0.5 + 0.5 * Math.sin(ramp(10.8, 11.5, t) * Math.PI);
    else if (t < 14.2) lid = 0.46 + 0.05 * Math.sin(t * 1.7);
    else lid = 0.5 + 0.5 * ease(ramp(14.2, 15.8, t));
    set(lid, 0.6, 1);
    return;
  }
  if (t < 18.4) {
    // ---- black again: into the cabin, morning
    set(1, 0.4, 0);
    faintEvent('wakeSetup', 16.6, () => morningInCabin());
    wakeCamera();
    return;
  }
  // ---- 3: waking in the bed
  wakeCamera();
  faintEvent('crackle', 18.6, () => audio.footstep('wood', 0.2));
  updateWakeLids(t, set, ramp);
  if (t > 24.5) endFaint();
}
// the cabin, the morning after: used by the rescue and by "continue"
function morningInCabin() {
      deer.goHome();
      stranger.root.visible = false;
      CLOCK.h = 7.2 + Math.random() * 0.3;
      Object.assign(weather, { storm: 0, target: 0, hold: 1e9, startStorm: false, aurora: 0, nextStorm: 260 + Math.random() * 160 });
      BODY.cold = 0; BODY.snow = 0; cloak.snow = 0; warmth = 1;
      G.uAccum.value = 0.65;
      const bed = settlement.interact.find((i) => i.id === 'bed');
      FAINT.pillow = bed.pos.clone().add(new THREE.Vector3(0.6, 0.27, -0.85));
      const fire = settlement.interact.find((i) => i.id === 'fire');
      FAINT.firePos = fire.pos.clone();
      P.pos.copy(bed.pos); P.pos.y = physics.groundHeight(P.pos.x, P.pos.z);
}
function updateWakeLids(t, set, ramp) {
  let lid;
  if (t < 19.6) lid = 1 - 0.4 * ease(ramp(18.4, 19.6, t));
  else if (t < 20.2) lid = 0.6 + 0.4 * Math.sin(ramp(19.6, 20.2, t) * Math.PI);
  else if (t < 21.0) lid = 0.6 - 0.35 * ease(ramp(20.2, 21.0, t));
  else if (t < 21.5) lid = 0.25 + 0.75 * Math.sin(ramp(21.0, 21.5, t) * Math.PI);
  else lid = 0.25 * (1 - ease(ramp(21.5, 22.8, t)));
  set(lid, 0.45 * (1 - ramp(19, 23, t)), 1);
}
// ---- the ice gives way: thrash, gasp, go under
function updateDrown(dt, t, set, ramp) {
  faintEvent('crack', 0.0, () => { audio.iceCrack(1); audio.splash(1.2); });
  const WY = LAYOUT.lake.y;
  // plunge under, bob up gasping, tire, sink
  const plunge = t < 0.35 ? -1.7 * Math.pow(t / 0.35, 0.6) : t < 1.0 ? lerp(-1.7, -1.42, ease(ramp(0.35, 1.0, t))) : -1.42;
  const bob = Math.sin(t * 4.2) * 0.08 * (1 - ramp(3.2, 4.6, t));
  const sink = ease(ramp(3.4, 5.6, t)) * 1.1;
  hero.root.position.set(P.pos.x, WY + plunge + bob - sink, P.pos.z);
  hero.root.rotation.y = P.heading;
  hero.update(dt, bodyArgs({ speed: 0, grounded: true, vy: 0, turnRate: 0, gust: W.gust, time, landVy: 0, drown: t + 0.001 }, false, 99, 0));
  // spray and slaps on the water while there is strength left
  FAINT.splashT -= dt;
  if (FAINT.splashT <= 0 && t < 4.4) {
    FAINT.splashT = 0.2 + Math.random() * 0.25 + ramp(2, 4.4, t) * 0.4;
    for (const side of ['L', 'R']) {
      hero.arms[side].hand.getWorldPosition(faintV);
      faintV.y = WY;
      atmo.puff(faintV, 0.7 + Math.random() * 0.7 * (1 - ramp(2, 4.4, t)));
    }
    audio.splash(0.35 + 0.4 * (1 - ramp(2, 4.4, t)));
  }
  if (t > 0.05 && t < 0.15) { faintV.set(P.pos.x, WY, P.pos.z); atmo.puff(faintV, 2.2); }
  // camera: low over the water beside the hole, slowly closing in
  const u = ease(ramp(0, 5, t));
  const yaw = FAINT.camYaw, r = lerp(3.8, 2.3, u);
  faintV.set(P.pos.x + Math.sin(yaw) * r, WY + lerp(1.6, 0.45, u), P.pos.z + Math.cos(yaw) * r);
  camera.position.lerpVectors(FAINT.camFrom, faintV, ease(ramp(0, 0.8, t)));
  camera.lookAt(P.pos.x, WY + lerp(0.5, 0.1, u), P.pos.z);
  const lid = t < 3.6 ? 0.15 * ramp(2.0, 3.6, t) : t < 4.0 ? 0.15 + 0.5 * ramp(3.6, 4.0, t) : t < 4.3 ? 0.65 - 0.25 * ramp(4.0, 4.3, t) : 0.4 + 0.6 * ramp(4.3, 5.3, t);
  set(lid, ramp(1.0, 4.0, t) * 0.55, t < 5.3 ? 1 : 0);
}
function placeStranger(dt) {
  // walks at the deer's shoulder, holding the halter
  const h = deer.heading, c = Math.cos(h), s = Math.sin(h);
  const x = deer.pos.x + s * 1.35 + c * 0.85, z = deer.pos.y + c * 1.35 - s * 0.85;
  stranger.root.position.set(x, terrainHeight(x, z) - 0.12, z);
  stranger.root.rotation.y = h;
  strangerArgs.speed = deer.speed; strangerArgs.time = time; strangerArgs.gust = W.gust;
  strangerArgs.struggle = weather.storm * 0.7;
  const ev = stranger.update(dt, strangerArgs);
  // lantern held out in the left hand, the right on the halter
  const A = stranger.arms;
  A.L.shoulder.rotation.x = -0.75 + Math.sin(time * 2.6) * 0.05; A.L.shoulder.rotation.z = 0.12; A.L.elbow.rotation.x = -0.55;
  A.R.shoulder.rotation.x = -0.55; A.R.shoulder.rotation.z = -0.32; A.R.elbow.rotation.x = -0.35;
  stranger.neck.rotation.y = -0.25 + Math.sin(time * 0.4) * 0.2;
  for (const e of ev) {
    if (e !== 'L' && e !== 'R') continue;
    deep.foot(e, stranger.footWorld(e, tmp), h);
  }
  // keep the shadow / snow / sound focus on the sled
  P.pos.set(deer.sf.x, terrainHeight(deer.sf.x, deer.sf.y), deer.sf.y);
}
function sledCamera(dt) {
  // lying on the sled, head at the back, looking past your boots at the deer
  const S = deer.sled.root;
  S.updateMatrixWorld(true);
  const sway = Math.sin(time * 1.3) * 0.04;
  sledCamL.set(0.05, 0.85, -0.95);
  sledLookL.set(-0.25 + sway, 1.35, 4.5);
  camera.position.copy(sledCamL).applyMatrix4(S.matrixWorld);
  faintV.copy(sledLookL).applyMatrix4(S.matrixWorld);
  camera.lookAt(faintV);
  camera.rotateZ(0.12 + Math.sin(time * 0.9) * 0.03);
}
function wakeCamera() {
  if (!FAINT.pillow) return;
  // on the pillow: the rafters first, then the head turns toward the fire
  const t = FAINT.t, u = ease(clamp((t - 21.2) / 2.6, 0, 1));
  camera.position.copy(FAINT.pillow);
  faintV.copy(FAINT.pillow).add(faintV2.set(-0.2, 3, 0.9));
  const toFire = faintV2.copy(FAINT.firePos).add(new THREE.Vector3(0, 0.5, 0));
  faintV.lerp(toFire, u);
  camera.lookAt(faintV);
  camera.rotateZ(0.25 * (1 - u));
}
function endFaint() {
  state = 'play';
  story.onRescued(FAINT.mode);
  input.enabled = true;
  hero.root.visible = true; cloak.mesh.visible = true;
  FAINT.lid = 0; FAINT.daze = 0; FAINT.fade = 1;
  // stand beside the bed, facing the fire
  const d = faintV.copy(FAINT.firePos).sub(P.pos);
  P.heading = Math.atan2(d.x, d.z);
  CAM.yaw = P.heading + Math.PI; CAM.pitch = 0.05;
  hero.root.position.copy(P.pos);
  hero.root.rotation.y = P.heading;
  hero.update(0.016, bodyArgs({ speed: 0, grounded: true, vy: 0, turnRate: 0, gust: 0, time, landVy: 0 }, true, 99, 0));
  cloak.reset();
  if (FAINT.wasFP) setFirstPerson(true);
  CAM.fpPos.set(1e9, 0, 0);
  CAM.pivot.copy(P.pos).add(tmp2.set(0, 1.5, 0));
}

// ------------------------------------------------------------------ fighting, talking, going down
const tutEl = document.getElementById('tut'), talkEl = document.getElementById('talk');
function setTut(html) {
  if (input.isTouch) html = html.replace('<b>RIGHT CLICK</b> or <b>F</b>', '<b>LAMP</b>').replace('<b>LEFT CLICK</b>', '<b>STAFF</b>').replace('<b>SPACE</b>', '<b>JUMP</b>');
  if (html) tutEl.innerHTML = html;
  tutEl.classList.toggle('on', !!html);
}
CAM.shake = 0;
combat.onBite = (w, hp) => {
  CAM.shake = 0.5;
  BODY.stagger += (Math.random() < 0.5 ? -1 : 1) * 0.9;
  P.vel.x += Math.sin(w.heading) * 3.5; P.vel.z += Math.cos(w.heading) * 3.5;
  if (hp <= 0.26 && hp > 0) showToast('Your breath is going. Get the light up. Get away from them.', 3.5);
};
combat.onStrike = () => { CAM.shake = Math.max(CAM.shake, 0.25); };
combat.onDodged = () => { audio.footstep('snow', 0.8); };
combat.onDown = () => startDown(pack.engaged);
const DOWN = { t: 0, moved: false };
function startDown(byPack = false) {
  if (state !== 'play') return;
  state = 'down'; DOWN.t = 0; DOWN.moved = false; DOWN.pack = byPack;
  input.enabled = false; ui.prompt.classList.remove('on'); setTut('');
  BODY.stagger += 1.2;
}
function updateDown(dt) {
  DOWN.t += dt;
  if (DOWN.t > 1.9 && !DOWN.moved && DOWN.pack) {
    // the pack: they had you, and they let you be
    DOWN.moved = true; pack.onPlayerDown(); combat.hp = 0.45; BODY.cold = Math.min(1, BODY.cold + 0.2);
  }
  if (DOWN.pack) {
    if (DOWN.t > 4.4) { state = 'play'; input.enabled = true; DOWN.pack = false; showToast('Snow against your cheek. Their prints all round you, close enough to touch. They could have finished it. They didn\'t.', 7); }
    return;
  }
  if (DOWN.t > 1.9 && !DOWN.moved) {
    DOWN.moved = true;
    story.onDowned();
    // come round on the hunter's bough bed, by the fire
    const f = story.firePos, r = story.rowanSpot;
    P.pos.set(f.x + (f.x - r.x) * 1.2, 0, f.z + (f.z - r.z) * 1.2);
    P.pos.y = physics.groundHeight(P.pos.x, P.pos.z); P.vel.set(0, 0, 0);
    P.heading = Math.atan2(f.x - P.pos.x, f.z - P.pos.z);
    CAM.yaw = P.heading + Math.PI + 0.5; CAM.pitch = 0.05;
    combat.hp = 0.5; warmth = 1;
  }
  if (DOWN.t > 4.4) {
    state = 'play'; input.enabled = true;
    showToast('Firelight. The smell of wet wool. Someone dragged you here.', 5);
  }
}
function setTalking(on, at) {
  if (on) {
    state = 'talk'; input.enabled = false; ui.prompt.classList.remove('on');
    // face him, and look over your own shoulder at him
    P.heading = Math.atan2(at.x - P.pos.x, at.z - P.pos.z); P.vel.set(0, 0, 0);
    CAM.yaw = Math.atan2(-(at.x - P.pos.x), -(at.z - P.pos.z)) - 0.45; CAM.pitch = 0.08;
    if (CAM.fp) setFirstPerson(false);
    CAM.dist = Math.min(CAM.dist, 3.6);
  } else if (state === 'talk') {
    state = 'play'; input.enabled = true;
    // the key that closed the talk must not open it again this frame
    input.edges.delete('KeyE'); input.edges.delete('Space');
  }
}
talkEl.addEventListener('click', () => { if (state === 'talk') story.talkInput('next'); });

function updateClockUI() {
  const t = fmtTime(CLOCK.h);
  const glyph = CLOCK.night > 0.5 ? '☾' : '☀';
  const txt = `<i>${glyph}</i>${t}`;
  if (ui.clock._t !== txt) { ui.clock.innerHTML = txt; ui.clock._t = txt; ui.pauseTime.textContent = t; }
  ui.clock.classList.toggle('on', state === 'play' || state === 'reading' || state === 'talk');
}

function setPaused(p) {
  if (p && state === 'play') {
    state = 'paused';
    ui.pause.classList.add('on');
    audio.setPaused(true);
    input.enabled = false;
  } else if (!p && state === 'paused') {
    state = 'play';
    ui.pause.classList.remove('on');
    audio.setPaused(false);
    input.enabled = true;
    input.requestLock();
  }
}
function begin() {
  if (state !== 'title' && state !== 'intro' && state !== 'gate') return;
  audio.init();
  audio.resume();
  state = 'play';
  input.enabled = true;
  ui.title.classList.remove('on');
  ui.title.classList.add('off');
  ui.bars.classList.add('off');
  ui.caption.classList.remove('on');
  ui.skip.classList.remove('on');
  ui.loading.classList.add('off');
  weather.target = 1; weather.hold = 1e9; weather.startStorm = true; // the blizzard holds until you reach shelter
  BODY.playT = 0;
  input.requestLock();
  story.onBegin((!params.has('skipintro') || params.has('letter')) && !params.has('noletter'));
}
// pick up where the last session left off: the morning in the cabin
function continueGame() {
  if (state !== 'gate') return;
  audio.init();
  audio.resume();
  story.restore();
  ui.loading.classList.add('off');
  setTimeout(() => ui.loading.classList.remove('gate'), 1700);
  ui.title.classList.add('off');
  ui.bars.classList.add('off');
  FAINT.done = true;
  showDeer(true);
  try { const sv = JSON.parse(localStorage.getItem('lw.sled') || 'null'); if (sv && sv.free) { deer.teleport(sv.x, sv.z, sv.h); deer.free = true; deer.home.set(sv.x, sv.z); } } catch (e) { /* no save */ }
  morningInCabin();
  CLOCK.h = 8.2;
  endFaint();
  // version 2 remembers where you were: out in the world you carry on from there
  // (near the cabin, and for a version 1 save, you wake in the cabin as before)
  const sp = saveGame.data.player, cab = LAYOUT.cabin;
  if (sp && !sp.indoor && Math.hypot(sp.x - cab.x, sp.z - cab.z) > 25) {
    P.pos.set(sp.x, physics.groundHeight(sp.x, sp.z, sp.y + 0.5), sp.z); P.vel.set(0, 0, 0);
    P.heading = sp.h || 0; CAM.yaw = P.heading + Math.PI; CAM.pitch = 0.06;
    CLOCK.h = saveGame.data.clock?.h ?? 8.2;
  }
  pack.restore(saveGame.data.pack);
  input.requestLock();
  story.card('Chapter I', 'The Last Traveler');
}
// ------------------------------------------------------------------ checkpoints
// every so often, at a safe moment, the save notes where you are (save.js)
const CHECK = { t: 20 };
function safeToSave() {
  return state === 'play' && !DRIVE.on && MANTLE.t < 0 && P.grounded && !combat.active && !combat.armed && !iceAt(P.pos.x, P.pos.z) && !!story.flags.rescued && !story.night && !story.talk;
}
function checkpoint() {
  saveGame.checkpoint({
    player: { x: +P.pos.x.toFixed(2), y: +P.pos.y.toFixed(2), z: +P.pos.z.toFixed(2), h: +P.heading.toFixed(3), indoor: isIndoor(P.pos) },
    clock: { h: +CLOCK.h.toFixed(3) }, pack: pack.saveData,
  });
}
function updateCheckpoint(dt) { if ((CHECK.t -= dt) <= 0) { CHECK.t = 20; if (safeToSave()) checkpoint(); } }

// ------------------------------------------------------------------ cinematic intro
// black -> wind and wolves in the dark -> the cabin's lights through the blizzard
// -> cut -> crane down out of the storm onto the traveller -> control.
const INTRO = {
  t: 0, fade: 0, fired: new Set(),
  // shot A: the lake shore, far from the houses - the lights over the forest and
  // in the still water, then the camera sinks to the ice as the storm rolls in
  A0: new THREE.Vector3(76, 1.8, 11), A1: new THREE.Vector3(82, 0.75, 12.5),
  AL0: new THREE.Vector3(140, 20, 15), AL1: new THREE.Vector3(143, 0, 17),
  B0: new THREE.Vector3(-2.6, 11.5, 22.5), BL0: new THREE.Vector3(3.5, 0.5, -24),
  END: 22,
};
const introPos = new THREE.Vector3(), introLook = new THREE.Vector3(), gameCamPos = new THREE.Vector3(), gameLook = new THREE.Vector3();
function startIntro() {
  if (state !== 'gate') return;
  audio.init();
  audio.resume();
  state = 'intro';
  INTRO.t = 0;
  CLOCK.h = 20.3;
  ui.loading.classList.add('off');
  setTimeout(() => ui.loading.classList.remove('gate'), 1700);
}
function skipIntro() {
  if (state === 'intro' && INTRO.t > 1.2 && INTRO.t < INTRO.END - 3) {
    INTRO.t = Math.max(INTRO.t, INTRO.END - 3);
    INTRO.fade = 1;
    ui.caption.classList.remove('on');
    ui.title.classList.remove('on');
  }
}
const ease = (x) => x * x * x * (x * (x * 6 - 15) + 10);
function introEvent(name, at, fn) { if (INTRO.t >= at && !INTRO.fired.has(name)) { INTRO.fired.add(name); fn(); } }
function updateIntro(dt) {
  const t = (INTRO.t += dt);
  introEvent('cap', 0.9, () => { ui.caption.textContent = 'Eleven winters after he fled, Elias came home to Eirn.'; ui.caption.classList.add('on'); });
  introEvent('wolf1', 1.6, () => audio.wolfChorus(0, 3, 0.65));
  introEvent('skip', 2.0, () => ui.skip.classList.add('on'));
  introEvent('capoff', 4.6, () => ui.caption.classList.remove('on'));
  introEvent('wolf2', 9.0, () => audio.wolfChorus(0, 4, 0.35));
  introEvent('title', 13.2, () => { ui.title.classList.add('cine', 'on'); ui.title.classList.remove('off'); });
  introEvent('titleoff', 18.6, () => ui.title.classList.remove('on'));
  introEvent('owl', 16.5, () => audio.owl());
  // fades: black, shot A in, dip to black for the cut, shot B in
  INTRO.fade = t < 3.2 ? 0 : t < 11.2 ? 1 : t < 12.2 ? 0 : 1;
  // the night is clear and the lights are up... until the storm comes down
  const stormIn = smoothstep(6.0, 11.0, t);
  weather.storm = weather.target = t < 12 ? 0.06 + stormIn * 0.94 : 1;
  weather.aurora = t < 12 ? 1 : 0; weather.toldAurora = false;
  // gameplay camera, used as the end of the crane move
  CAM.yaw = 0.1; CAM.pitch = 0.06;
  updateCamera(dt, false);
  gameCamPos.copy(camera.position);
  gameLook.copy(lookAtV);
  if (t < 12.0) {
    const u = ease(clamp((t - 3.0) / 9.0, 0, 1));
    introPos.lerpVectors(INTRO.A0, INTRO.A1, u);
    introLook.lerpVectors(INTRO.AL0, INTRO.AL1, ease(clamp((t - 5.5) / 6.0, 0, 1)));
    introPos.y += Math.sin(t * 0.9) * 0.04; // a handheld breath, nothing more
  } else {
    const u = ease(clamp((t - 12.0) / (INTRO.END - 12.0), 0, 1));
    introPos.lerpVectors(INTRO.B0, gameCamPos, u);
    introLook.lerpVectors(INTRO.BL0, gameLook, ease(clamp((t - 13) / (INTRO.END - 13), 0, 1)));
  }
  camera.position.copy(introPos);
  camera.lookAt(introLook);
  if (t >= INTRO.END) begin();
}
addEventListener('keydown', () => skipIntro());
addEventListener('pointerdown', () => { if (state === 'intro') skipIntro(); });
const enterGame = () => (story.canContinue && !params.has('skipintro') ? continueGame() : startIntro());
ui.loading.addEventListener('click', enterGame);
ui.loading.addEventListener('touchend', (e) => { e.preventDefault(); if (e.target.id === 'newGame') { startOver(); return; } enterGame(); });
function startOver() { story.clearSave(); location.reload(); }
ui.resume.addEventListener('click', () => setPaused(false));
ui.musicBtn.addEventListener('click', () => {
  musicOn = !musicOn;
  audio.musicOn = musicOn;
  ui.musicBtn.textContent = `Music: ${musicOn ? 'On' : 'Off'}`;
});
// quality: saved, applied by reloading (the world is built once, at load)
{
  const QB = document.getElementById('qualityBtn'), names = { low: 'Low', mid: 'Medium', high: 'High' };
  QB.textContent = `Quality: ${names[tier] || tier}`;
  QB.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = { low: 'mid', mid: 'high', high: 'low' }[tier] || 'mid';
    try { localStorage.setItem('thelastwinter.quality', next); } catch (err) { /* ignore */ }
    story.save();
    QB.textContent = `Quality: ${names[next]} (reloading…)`;
    const u = new URL(location.href); u.searchParams.delete('q'); u.searchParams.delete('skipintro');
    setTimeout(() => location.replace(u.toString()), 300);
  });
}
// mini map, once he has his map back; tap it to unfold the whole sheet
const miniEl = document.getElementById('minimap'), goalEl = document.getElementById('goal');
miniEl.addEventListener('click', (e) => { e.stopPropagation(); openMap(); });
miniEl.addEventListener('touchstart', (e) => { e.stopPropagation(); e.preventDefault(); openMap(); }, { passive: false });
let miniT = 0;
function updateMini(dt) {
  const show = state === 'play' && !params.has('nomini');
  miniEl.classList.toggle('on', show);
  goalEl.classList.toggle('on', show && !!story.objectiveText);
  if (!show) return;
  if (goalEl.textContent !== story.objectiveText) goalEl.textContent = story.objectiveText;
  miniT -= dt; if (miniT > 0) return; miniT = 0.1;
  (homeSheet(P.pos) ? cmap : cmapW).mini(miniEl, allMarks(), P.pos, P.heading, performance.now(), story.target());
}
ui.pixelBtn.addEventListener('click', () => {
  pixelMode = (pixelMode + 1) % PIXEL_MODES.length;
  ui.pixelBtn.textContent = `Pixels: ${PIXEL_MODES[pixelMode].name}`;
  resize();
});
ui.note.addEventListener('click', () => closeNote());
canvas.addEventListener('click', () => { if (state === 'play' && !input.locked) input.requestLock(); });

let noteId = null;
function openNote(id = 'cabin') {
  const n = NOTES[id] || NOTES.cabin;
  noteId = id;
  const paper = ui.note.querySelector('.paper');
  paper.innerHTML = n.slice(0, -1).map((t) => `<p>${t}</p>`).join('') + `<div class="sig">${n[n.length - 1]}</div><div class="close">PRESS E OR CLICK TO PUT IT DOWN</div>`;
  state = 'reading';
  ui.note.classList.add('on');
  input.enabled = false;
}
function closeNote() {
  if (state !== 'reading') return;
  state = 'play';
  ui.note.classList.remove('on');
  input.enabled = true;
  story.onNoteClosed(noteId);
}
// ------------------------------------------------------------------ journal
let journalFrom = 'play';
function openJournal() {
  if (state !== 'play' && state !== 'paused') return;
  journalFrom = state;
  if (state === 'paused') ui.pause.classList.remove('on');
  state = 'journal';
  input.enabled = false;
  ui.prompt.classList.remove('on');
  story.openJournal();
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeJournal() {
  if (state !== 'journal') return;
  story.closeJournal();
  if (journalFrom === 'paused') { state = 'paused'; ui.pause.classList.add('on'); return; }
  state = 'play';
  input.enabled = true;
  input.requestLock();
}
// ------------------------------------------------------------------ map
let mapFrom = 'play';
function openMap() {
  if (!story.flags.map || (state !== 'play' && state !== 'paused')) return;
  mapFrom = state;
  if (state === 'paused') ui.pause.classList.remove('on');
  state = 'map';
  input.enabled = false;
  ui.prompt.classList.remove('on');
  (homeSheet(P.pos) ? cmap : cmapW).open(allMarks(), P.pos, P.heading);
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeMap() {
  if (state !== 'map') return;
  cmap.close();
  if (mapFrom === 'paused') { state = 'paused'; ui.pause.classList.add('on'); return; }
  state = 'play';
  input.enabled = true;
  input.requestLock();
}
document.getElementById('map').addEventListener('click', () => closeMap());
document.getElementById('mapBtn').addEventListener('click', (e) => { e.stopPropagation(); openMap(); });
ui.journal = document.getElementById('journal');
ui.journal.addEventListener('click', () => closeJournal());
document.getElementById('journalBtn').addEventListener('click', (e) => { e.stopPropagation(); openJournal(); });

// ------------------------------------------------------------------ simulation
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const camSide = new THREE.Vector3(), camBack = new THREE.Vector3(), camTarget = new THREE.Vector3();
const camFwd = new THREE.Vector3(), camRight = new THREE.Vector3(), lookV = new THREE.Vector3(), lookAtV = new THREE.Vector3();
let interactTarget = null;
// climbing over a fallen trunk too high to step over
const MANTLE = { t: -1, push: 0, dur: 1, from: new THREE.Vector3(), to: new THREE.Vector3(), top: 0, heading: 0 };
// crouching: slower, quieter, lower to the snow (C toggles it; running stands you up)
const CROUCH = { on: false, k: 0 };
function tryMantle(hl) {
  const L = hl.L, q = physics.logAt(L, P.pos.x, P.pos.z, {});
  const cx = L.ax + L.dx * q.t, cz = L.az + L.dz * q.t;
  const lx = cx - q.nx * (L.r + 0.5), lz = cz - q.nz * (L.r + 0.5), ly = terrainHeight(lx, lz);
  if (q.top - ly > 2.2 || openWaterAt(lx, lz, -1) || physics.blocked(lx, ly + 0.9, lz, 0.3)) return false;
  Object.assign(MANTLE, { t: 0, push: 0, dur: 0.62 + (q.top - P.pos.y) * 0.32, top: q.top + 0.04, heading: Math.atan2(-q.nx, -q.nz) });
  MANTLE.from.copy(P.pos); MANTLE.to.set(lx, ly, lz);
  P.vel.set(0, 0, 0); P.vy = 0;
  audio.footstep('wood', 0.7);
  return true;
}
function updateMantle(dt, playing) {
  const M = MANTLE;
  if (state === 'play') M.t += dt / M.dur;
  const k = Math.min(1, M.t), u = smoothstep(0.12, 0.88, k);
  P.pos.x = lerp(M.from.x, M.to.x, u); P.pos.z = lerp(M.from.z, M.to.z, u);
  const base = lerp(M.from.y, M.to.y, u);
  P.pos.y = base + Math.max(0, M.top - lerp(M.from.y, M.to.y, 0.5)) * Math.sin(Math.PI * clamp((k - 0.04) / 0.86, 0, 1));
  P.vel.set(0, 0, 0); P.vy = 0; P.grounded = true;
  const prevH = P.heading;
  P.heading += clamp(angleDiff(P.heading, M.heading), -8 * dt, 8 * dt);
  P.turnRate = damp(P.turnRate, angleDiff(prevH, P.heading) / Math.max(dt, 1e-4), 10, dt);
  hero.root.position.copy(P.pos);
  hero.root.rotation.y = P.heading;
  hero.update(dt, bodyArgs({ speed: 0.5, grounded: true, vy: 0, turnRate: P.turnRate, gust: W.gust, time, landVy: 0, accel: 0, lanternUp: false, swing: -1, dodge: 0, mantle: k, crouch: 0 }, false, 99, 0.5));
  ui.prompt.classList.remove('on');
  if (k >= 0.5 && !M.over) { M.over = true; audio.footstep('wood', 0.45); }
  if (k >= 1) {
    M.t = -1; M.over = false;
    P.pos.y = physics.groundHeight(P.pos.x, P.pos.z, P.pos.y + 0.3);
    audio.footstep('snow', 1.1); atmo.puff(P.pos, 1.1); deep.body(P.pos, P.heading, 0.22);
    SENSE.noise = Math.max(SENSE.noise, 0.7);
  }
}
// noise and scent, for the creatures
function updateSense(dt, hs, running) {
  const S = SENSE;
  const target = hs < 0.25 ? 0.04 : CROUCH.k > 0.5 ? 0.14 : running && hs > 3.5 ? 0.9 : 0.4;
  S.noise = Math.max(target, S.noise - dt * 0.6);
  S.crouch = CROUCH.k; S.lantern = combat.lanternUp ? 1 : 0; S.pos = P.pos;
  if (Math.hypot(P.pos.x - S.lastX, P.pos.z - S.lastZ) > 2) {
    S.lastX = P.pos.x; S.lastZ = P.pos.z;
    S.trail.push({ x: P.pos.x, z: P.pos.z, t: time });
    if (S.trail.length > 400) S.trail.shift();
  }
}
let footFx = 0;

function isIndoor(p) {
  return settlement.indoorAt(p) >= 0;
}

// ------------------------------------------------------------------ body: cold, snow, breath
const cloakWind = new THREE.Vector2();
const mouthV = new THREE.Vector3(), breathDir = new THREE.Vector3();
function bodyArgs(a, indoor, fireDist, speed) {
  const h = P.heading, c = Math.cos(h), sn = Math.sin(h);
  const k = indoor ? 0 : 1;
  a.wind = { x: (W.vec.x * c - W.vec.y * sn) * k, z: (W.vec.x * sn + W.vec.y * c) * k };
  a.struggle = indoor ? 0 : weather.storm;
  a.cold = BODY.cold;
  a.snow = BODY.snow;
  a.warming = fireDist < 2.9 && speed < 0.3 ? 1 : 0;
  a.stagger = BODY.stagger; BODY.stagger = 0;
  return a;
}
function updateBody(dt, indoor) {
  const playing = state === 'play';
  const st = indoor ? 0 : weather.storm;
  const fd = settlement.fireDist(P.pos);
  const hs = Math.hypot(P.vel.x, P.vel.z);
  if (playing || state === 'intro') {
    let rate;
    if (fd < 3.2) rate = -0.09;
    else if (indoor) rate = -0.035;
    else rate = 0.003 + st * 0.008 + W.gust * st * 0.003 - smoothstep(2.5, 4, hs) * 0.002;
    BODY.cold = clamp(BODY.cold + rate * dt - warmth * 0.02 * dt, 0, 1);
  }
  BODY.snowRate = fd < 3.2 ? -0.12 : indoor ? -0.04 : 0.0015 + st * 0.012;
  BODY.snow = clamp(BODY.snow + BODY.snowRate * dt, 0, 1);
  post.uniforms.uFrost.value = damp(post.uniforms.uFrost.value, smoothstep(0.5, 1, BODY.cold) * 0.85, 1.5, dt);
  if (playing) {
    if (BODY.cold > 0.78 && !BODY.warnedCold) { BODY.warnedCold = true; BODY.wasCold = true; showToast('Your fingers are going numb. Find a fire.', 5); }
    if (BODY.cold < 0.55) BODY.warnedCold = false;
    if (BODY.wasCold && BODY.cold < 0.15) { BODY.wasCold = false; showToast('Warmth creeps back into your hands.', 4); }
  }
  // breath: quicker and heavier when running or fighting the wind; thick in the cold
  BODY.breathT -= dt;
  if (BODY.breathT <= 0) {
    const runK = smoothstep(2.5, 4, hs);
    BODY.breathT = 2.4 - runK * 1.2 - st * 0.7 + Math.random() * 0.4;
    const vis = indoor ? (fd < 3.2 ? 0 : 0.25) : 0.55 + BODY.cold * 0.45;
    if (vis > 0) {
      hero.neck.localToWorld(mouthV.set(0, 0.08, 0.17));
      breathDir.set(Math.sin(P.heading), 0, Math.cos(P.heading));
      atmo.breath(mouthV, breathDir, vis);
    }
  }
  // teeth chattering when frozen
  BODY.chatterT -= dt;
  if (BODY.chatterT <= 0) {
    BODY.chatterT = 3 + Math.random() * 5;
    if (BODY.cold > 0.6 && playing && audio.ready) audio.chatter(BODY.cold);
  }
}

const HOMEVIS = { far: false, n: 0, list: null };
// ------------------------------------------------------------------ driving the sled
const DRIVE = { on: false, hinted: (() => { try { return localStorage.getItem('lw.sledHint') === '1'; } catch (e) { return false; } })(), lookT: 0 };
const canDrive = () => deer.group.visible && !deer.scripted && story.flags.noteR && !combat.active;
function startDrive() {
  DRIVE.on = true;
  deer.driven = true; deer.free = true; deer.speed = 0;
  deer.heading = deer.sledHeading();
  audio.bell(0.6);
  if (!DRIVE.hinted) {
    DRIVE.hinted = true; try { localStorage.setItem('lw.sledHint', '1'); } catch (e) { /* private */ }
    setTut(input.isTouch ? '<b>JOYSTICK</b> forward to urge her on, back to rein in, left and right to steer · <b>✋</b> to step off' : '<b>W</b> urge her on · <b>S</b> rein in · <b>A D</b> steer · <b>SPACE</b> brake · <b>E</b> step off');
    setTimeout(() => setTut(''), 9000);
  } else showToast('You step onto the runners and take the reins.', 2.5);
}
function stopDrive() {
  const [x, z] = deer.dismountSpot();
  deer.park();
  DRIVE.on = false;
  audio.runner?.(0);
  P.pos.set(x, physics.groundHeight(x, z), z); P.vel.set(0, 0, 0); P.vy = 0; P.grounded = true;
  try { localStorage.setItem('lw.sled', JSON.stringify({ x: deer.pos.x, z: deer.pos.y, h: deer.heading, free: deer.free })); } catch (e) { /* private */ }
}
function updateDrive(dt, playing) {
  if (!['play', 'paused', 'map', 'journal', 'reading'].includes(state)) { stopDrive(); return false; }
  const mv = playing ? input.move : { x: 0, y: 0 };
  deer.drive.thr = mv.y; deer.drive.steer = mv.x; deer.drive.brake = playing && input.keys?.has?.('Space');
  deer.update(dt, time, P.pos, audio, atmo);
  const prevH = P.heading;
  deer.riderSpot(P.pos);
  P.heading = deer.sledHeading();
  P.vel.set(deer.vel.x, 0, deer.vel.y); P.vy = 0; P.grounded = true;
  P.turnRate = damp(P.turnRate, angleDiff(prevH, P.heading) / Math.max(dt, 1e-4), 10, dt);
  if (deer.bumped) { CAM.shake = Math.max(CAM.shake, deer.bumped * 0.5); BODY.stagger += (Math.random() < 0.5 ? -1 : 1) * deer.bumped * 0.6; deer.bumped = 0; }
  // the camera swings in behind the sled while you drive, unless you are looking around
  DRIVE.lookT = (Math.abs(input.look.dx) + Math.abs(input.look.dy) > 0.5) ? 1.6 : DRIVE.lookT - dt;
  if (DRIVE.lookT <= 0 && Math.abs(deer.speed) > 0.8 && !CAM.fp) CAM.yaw += angleDiff(CAM.yaw, P.heading + Math.PI) * (1 - Math.exp(-dt * 1.8 * clamp(Math.abs(deer.speed) / 4, 0.3, 1)));
  hero.root.position.copy(P.pos);
  hero.root.rotation.y = P.heading;
  hero.update(dt, bodyArgs({ speed: 0, grounded: true, vy: 0, turnRate: P.turnRate, gust: W.gust, time, landVy: 0, accel: deer.speed > 0.5 ? 0 : 0, lanternUp: false, swing: -1, dodge: 0 }, false, 99, 0));
  ui.prompt.innerHTML = `<b>${input.isTouch ? '✋' : 'E'}</b> Step off the sled`;
  ui.prompt.classList.toggle('on', playing);
  if (playing && input.pressed('KeyE')) stopDrive();
  return false;
}

function updatePlayer(dt) {
  const playing = state === 'play';
  // camera rotation
  if (playing) {
    const sens = input.isTouch ? 0.0042 : 0.0024;
    CAM.yaw -= input.look.dx * sens;
    CAM.pitch = clamp(CAM.pitch - input.look.dy * sens, CAM.fp ? -1.3 : -0.95, CAM.fp ? 1.2 : 0.5);
    if (input.pressed('KeyV')) setFirstPerson(!CAM.fp);
    if (CAM.fp && input.zoom > 0) { setFirstPerson(false); CAM.dist = 2.4; }
    else if (!CAM.fp && input.zoom < 0 && CAM.dist <= 2.41) setFirstPerson(true);
    else if (!CAM.fp) CAM.dist = clamp(CAM.dist + input.zoom * 0.45, 2.4, 8);
  }
  camFwd.set(-Math.sin(CAM.yaw), 0, -Math.cos(CAM.yaw));
  camRight.set(Math.cos(CAM.yaw), 0, -Math.sin(CAM.yaw));
  if (DRIVE.on) return updateDrive(dt, playing);
  if (MANTLE.t >= 0) return updateMantle(dt, playing);

  const mv = playing ? input.move : { x: 0, y: 0 };
  const running = playing && input.run;
  const indoor = isIndoor(P.pos);
  if (playing && (input.pressed('KeyC') || input.pressed('Crouch'))) { CROUCH.on = !CROUCH.on; if (CROUCH.on && !CROUCH.told) { CROUCH.told = true; showToast('Low and slow: quieter in the snow, harder to see. C again to stand.', 4.5); } }
  if (running && Math.hypot(mv.x, mv.y) > 0.1) CROUCH.on = false;
  CROUCH.k = damp(CROUCH.k, CROUCH.on && !combat.active ? 1 : 0, 7, dt);
  const want = tmp.copy(camFwd).multiplyScalar(mv.y).addScaledVector(camRight, mv.x);
  const wl = want.length();
  const cbo = combat.control(dt, input, playing, P.grounded, P.heading, { x: wl > 0.01 ? want.x / wl : 0, z: wl > 0.01 ? want.z / wl : 0 });
  ui.touch.classList.toggle('fight', combat.active || !!combat.armed);
  // the storm fights every step: slower into the wind, no proper running, numb legs when frozen
  const stormK = indoor ? 0 : weather.storm;
  const wlen = W.vec.length() || 1;
  const head = wl > 0.01 ? Math.max(0, -(want.x * W.vec.x + want.z * W.vec.y) / (wl * wlen)) : 0;
  let maxSp = (running && !cbo.noRun ? lerp(RUN, WALK * 1.45, smoothstep(0.3, 0.9, stormK)) : WALK) * (indoor ? 0.85 : 1) * cbo.speedMul * lerp(1, 0.5, CROUCH.k);
  maxSp *= 1 - stormK * (0.15 + 0.3 * head) * (0.8 + W.gust * 0.3);
  maxSp *= 1 - smoothstep(0.6, 1, BODY.cold) * 0.22;
  // slopes: slower climbing, a touch quicker going down (terrain only, not floors)
  if (!indoor && wl > 0.01) {
    const h0 = terrainHeight(P.pos.x, P.pos.z), h1 = terrainHeight(P.pos.x + want.x / wl * 0.8, P.pos.z + want.z / wl * 0.8);
    const grade = (h1 - h0) / 0.8;
    P.grade = damp(P.grade || 0, grade, 6, dt);
    maxSp *= P.grade > 0 ? 1 - clamp(P.grade, 0, 0.9) * 0.5 : 1 + clamp(-P.grade, 0, 0.5) * 0.15;
  }
  const target = tmp2.copy(want).multiplyScalar(maxSp);
  // snow makes us sluggish to accelerate; quick to stop
  // responsive but with weight: a beat to get going, a short settle to stop
  let accel = wl > 0.01 ? (running ? 6 : 8.5) : 11;
  // lake ice: boots find little grip - slow to get going, slow to stop, you slide
  P.onIce = !indoor && iceAt(P.pos.x, P.pos.z) > 0.5;
  if (P.onIce) {
    accel = wl > 0.01 ? (running ? 1.3 : 1.8) : 0.55;
    const hs0 = Math.hypot(P.vel.x, P.vel.z);
    // stopping or turning hard at speed costs your balance
    const slip = hs0 > 1.6 && (wl < 0.01 || (P.vel.x * target.x + P.vel.z * target.z) < hs0 * hs0 * 0.3);
    P.slipCD = (P.slipCD || 0) - dt;
    if (slip && P.slipCD <= 0 && Math.random() < dt * 2.5) {
      P.slipCD = 1.2;
      BODY.stagger += (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.4);
      audio.footstep('snow', 0.5);
    }
  }
  if (P.grounded) {
    P.vel.x = damp(P.vel.x, target.x, accel, dt);
    P.vel.z = damp(P.vel.z, target.z, accel, dt);
  } else {
    P.vel.x = damp(P.vel.x, target.x, 1.2, dt);
    P.vel.z = damp(P.vel.z, target.z, 1.2, dt);
  }
  // springing aside overrides everything for a moment
  if (cbo.dodgeVel) { P.vel.x = cbo.dodgeVel.x; P.vel.z = cbo.dodgeVel.z; }
  // heading turns toward travel direction
  const prevHeading = P.heading;
  // in a fight, with the lantern up or the staff swinging, you face where you look
  const aim = combat.active && (cbo.lanternUp || cbo.swing >= 0);
  if (wl > 0.05 || CAM.fp || aim) {
    // first person: the body always faces where you look
    const desired = CAM.fp || aim ? CAM.yaw + Math.PI : Math.atan2(want.x, want.z);
    const d = angleDiff(P.heading, desired);
    const turnSpeed = CAM.fp ? 18 : running ? 7 : 9;
    P.heading += clamp(d, -turnSpeed * dt, turnSpeed * dt) * (Math.abs(d) > 2.5 ? 1 : 1);
  }
  P.turnRate = damp(P.turnRate, angleDiff(prevHeading, P.heading) / Math.max(dt, 1e-4), 10, dt);

  // a trunk too high to step over: keep pushing into it, or press Space, to climb over
  const hl = P.hitLog;
  if (hl && playing && P.grounded && !combat.active && wl > 0.01) {
    const into = -(want.x * hl.nx + want.z * hl.nz) / wl, h = hl.top - P.pos.y;
    if (into > 0.5 && h > 0.4 && h < 1.4) {
      MANTLE.push += dt;
      if ((MANTLE.push > 0.25 || input.pressed('Space')) && tryMantle(hl)) return;
    } else MANTLE.push = 0;
  } else MANTLE.push = Math.max(0, MANTLE.push - dt * 2);
  // jump
  if (playing && input.pressed('Space') && P.grounded && !cbo.noJump) {
    P.vy = 4.6;
    P.grounded = false;
    audio.footstep(indoor ? 'wood' : 'snow', 0.7);
    if (!indoor) atmo.puff(P.pos, 1.2);
  }
  // integrate
  // the gale shoves you around; strong gusts make you stagger
  if (stormK > 0.05 && P.grounded) {
    const push = stormK * (0.06 + W.gust * 0.32);
    P.pos.x += (W.vec.x / wlen) * push * dt;
    P.pos.z += (W.vec.y / wlen) * push * dt;
    BODY.gustCD -= dt;
    if (W.gust > 0.72 && stormK > 0.45 && BODY.gustCD <= 0) {
      BODY.gustCD = 4 + Math.random() * 5;
      const c = Math.cos(P.heading), sn = Math.sin(P.heading);
      const sideW = (W.vec.x * c - W.vec.y * sn) / wlen;
      BODY.stagger = (sideW >= 0 ? 1 : -1) * (0.5 + Math.random() * 0.4);
      P.vel.x += (W.vec.x / wlen) * 1.6 * stormK;
      P.vel.z += (W.vec.y / wlen) * 1.6 * stormK;
      audio.footstep('snow', 0.9);
    }
  }
  const ox = P.pos.x, oz = P.pos.z;
  P.pos.x += P.vel.x * dt;
  P.pos.z += P.vel.z * dt;
  physics.resolve(P.pos, 0.33);
  P.hitLog = physics.hitLog; // other bodies resolve after us: keep our own contact
  // velocity follows what actually happened: pressed against a trunk you slide along it
  // (or stop) and the legs slow with you, instead of marching on the spot
  if (dt > 1e-4 && !cbo.dodgeVel) {
    const ax = (P.pos.x - ox) / dt, az = (P.pos.z - oz) / dt, want2 = Math.hypot(P.vel.x, P.vel.z), got = Math.hypot(ax, az);
    if (got < want2 - 0.05) { const k = got / Math.max(want2, 1e-3); P.vel.x = ax; P.vel.z = az; P.blockedK = 1 - k; } else P.blockedK = 0;
  }
  // the ice thins toward the open water: it groans, then - only once you are
  // really out over the black water - it breaks
  if (state === 'play' && openWaterAt(P.pos.x, P.pos.z, -2.5)) {
    if (!P.warnedIce) { P.warnedIce = true; showToast('The ice groans and flexes under your feet.', 3.5); audio.iceCrack(0.35); }
    if (openWaterAt(P.pos.x, P.pos.z, 0.45)) startFaint('drown');
  } else if (!openWaterAt(P.pos.x, P.pos.z, -6)) P.warnedIce = false;
  // the edge of the world: the mountains ring the land (no wall in ordinary country)
  {
    const m = 30, cx = clamp(P.pos.x, WORLD.x0 + m, WORLD.x1 - m), cz = clamp(P.pos.z, WORLD.z0 + m, WORLD.z1 - m);
    if (cx !== P.pos.x || cz !== P.pos.z) {
      P.pos.x = cx; P.pos.z = cz;
      if (!P.warned) { showToast('The mountains close in. There is no way on from here.'); P.warned = true; }
    } else if (P.warned && P.pos.x > WORLD.x0 + m + 8 && P.pos.x < WORLD.x1 - m - 8 && P.pos.z > WORLD.z0 + m + 8 && P.pos.z < WORLD.z1 - m - 8) P.warned = false;
  }

  const ground = physics.groundHeight(P.pos.x, P.pos.z, P.pos.y);
  P.vy -= 18 * dt;
  P.pos.y += P.vy * dt;
  if (P.pos.y <= ground) {
    if (!P.grounded) P.landVy = P.vy;
    // step up smoothly onto porch / stairs
    if (ground - P.pos.y > 0.05 && P.grounded) P.pos.y = damp(P.pos.y, ground, 25, dt);
    else P.pos.y = ground;
    P.vy = 0;
    P.grounded = true;
  } else if (P.pos.y - ground > 0.12 || P.vy > 0) {
    if (P.grounded && P.vy <= 0 && P.pos.y - ground < 0.65) { P.pos.y = damp(P.pos.y, ground, 18, dt); if (Math.abs(P.pos.y - ground) < 0.02) P.pos.y = ground; }
    else P.grounded = false;
  }

  // character animation
  const hs = Math.hypot(P.vel.x, P.vel.z);
  P.accel = damp(P.accel || 0, (hs - (P.prevHs ?? hs)) / Math.max(dt, 1e-3), 10, dt); P.prevHs = hs;
  hero.root.position.copy(P.pos);
  const onIce = iceAt(P.pos.x, P.pos.z);
  hero.root.position.y += indoor || P.pos.y - terrainHeight(P.pos.x, P.pos.z) > 0.08 ? 0 : onIce ? 0.055 : -0.14; // boots sink into the snow, stand on the ice (and on a trunk)
  hero.root.rotation.y = P.heading;
  const fireNear = settlement.fireDist(P.pos);
  // sliding on the ice: the legs only walk as fast as you push
  const gait = P.onIce ? Math.min(hs, target.length() + 0.15) : hs;
  const events = hero.update(dt, bodyArgs({ speed: gait, grounded: P.grounded, vy: P.vy, turnRate: P.turnRate, gust: W.gust, time, landVy: P.landVy, accel: P.accel, lanternUp: cbo.lanternUp, swing: cbo.swing, dodge: cbo.dodge, mantle: -1, crouch: CROUCH.k }, indoor, fireNear, hs));
  updateSense(dt, hs, running);
  if (cbo.swing >= 0) SENSE.noise = Math.max(SENSE.noise, 0.8);
  for (const ev of events) {
    if (ev === 'land') {
      audio.footstep(indoor ? 'wood' : 'snow', 1.2);
      if (!indoor) { atmo.puff(P.pos, 1.4); deep.body(P.pos, P.heading, 0.28); }
      continue;
    }
    const fp = hero.footWorld(ev, tmp);
    const side = ev === 'L' ? 1 : -1;
    const runK = smoothstep(2.5, 4, hs);
    audio.footstep(indoor ? 'wood' : 'snow', 0.55 + runK * 0.5);
    if (!indoor && P.pos.y - terrainHeight(P.pos.x, P.pos.z) < 0.2) {
      if (iceAt(fp.x, fp.z) < 0.5) deep.foot(ev, fp, P.heading);
      if (runK > 0.2 || Math.random() < 0.3) atmo.puff(fp, 0.4 + runK * 0.8);
    }
  }

  // the staff pokes holes in the snow
  if (!indoor) {
    hero.staffTip.getWorldPosition(tmp2);
    deep.staffCD -= dt;
    if (deep.staffCD <= 0 && tmp2.y - terrainHeight(tmp2.x, tmp2.z) < 0.08) {
      if (!deep.lastStaff || Math.hypot(tmp2.x - deep.lastStaff.x, tmp2.z - deep.lastStaff.z) > 0.25) {
        deep.staff(tmp2); deep.lastStaff = { x: tmp2.x, z: tmp2.z }; deep.staffCD = 0.2;
      }
    }
  }

  // interaction
  interactTarget = null;
  let best = Infinity;
  for (const it of settlement.interact) {
    const d = Math.hypot(it.pos.x - P.pos.x, it.pos.z - P.pos.z);
    if (it.id === 'sled' && !canDrive()) continue;
    if (d < it.radius && d < best && Math.abs(it.pos.y - (P.pos.y + 1)) < 1.6) { best = d; interactTarget = it; }
  }
  if (interactTarget && state === 'play') {
    let label = interactTarget.label;
    if (interactTarget.id === 'door') label = interactTarget.door.open ? 'Close the door' : 'Open the door';
    if (interactTarget.id === 'bed') label = CLOCK.h >= 18 || CLOCK.h < 5 ? 'Sleep until morning' : 'Rest a while';
    ui.prompt.innerHTML = `<b>${input.isTouch ? '✋' : 'E'}</b> ${label}`;
    ui.prompt.classList.add('on');
    if (input.pressed('KeyE')) {
      if (interactTarget.id === 'door') { settlement.toggleDoor(interactTarget.door); audio.door(); }
      else if (interactTarget.id === 'note') openNote(interactTarget.note);
      else if (interactTarget.id === 'story') story.interact(interactTarget.key);
      else if (interactTarget.id === 'bed') startSleep();
      else if (interactTarget.id === 'deer') {
        deer.pat(audio, atmo);
        const who = story.flags.noteR ? 'Tuva' : 'The reindeer';
        const lines = [`${who} leans into your mitten. Her winter coat is thick and warm.`, `${who} snorts a cloud of breath and nudges your pack, looking for lichen.`, `Frost glitters in her fur. The bells on her collar answer softly.`];
        showToast(lines[Math.floor(Math.random() * lines.length)], 5);
      }
      else if (interactTarget.id === 'world') interactTarget.act();
      else if (interactTarget.id === 'sled') startDrive();
      else if (interactTarget.id === 'fire') { warmth = 1; BODY.cold = Math.max(0, BODY.cold - 0.25); showToast('The fire crackles. For a moment, the cold forgets you.', 5); }
    }
  } else ui.prompt.classList.remove('on');
  return indoor;
}

function setFirstPerson(on) {
  CAM.fp = on;
  hero.fp = on;
  if (on) { CAM.pitch = clamp(CAM.pitch, -0.6, 0.6); CAM.fpPos.set(1e9, 0, 0); }
  camera.near = on ? 0.04 : 0.08; camera.updateProjectionMatrix();
  showToast(on ? 'First person' : 'Third person', 1.4);
}
const fpV = new THREE.Vector3();
function updateFirstPerson(dt) {
  const cp = Math.cos(CAM.pitch), sp = Math.sin(CAM.pitch);
  const look = lookV.set(-Math.sin(CAM.yaw) * cp, sp, -Math.cos(CAM.yaw) * cp);
  // the eyes ride on the head bone: the gait's bob and sway come through
  hero.head.getWorldPosition(fpV);
  // ahead of the face (more when looking down, so the chest stays below the lens)
  const fwdK = 0.2 + Math.max(0, -sp) * 0.22;
  fpV.x += Math.sin(P.heading) * fwdK; fpV.z += Math.cos(P.heading) * fwdK; fpV.y += 0.06;
  if (CAM.fpPos.distanceTo(fpV) > 1.5) CAM.fpPos.copy(fpV);
  CAM.fpPos.x = damp(CAM.fpPos.x, fpV.x, 30, dt);
  CAM.fpPos.z = damp(CAM.fpPos.z, fpV.z, 30, dt);
  CAM.fpPos.y = damp(CAM.fpPos.y, fpV.y, 16, dt);
  CAM.pos.copy(CAM.fpPos);
  CAM.pivot.copy(P.pos).add(tmp2.set(0, 1.5, 0));
  camera.position.copy(CAM.pos);
  camera.lookAt(lookAtV.copy(CAM.pos).add(look));
  // a little roll with the stride and the wind
  camera.rotateZ(hero.hips.rotation.z * 0.25 + (W.gust * weather.storm) * Math.sin(time * 9) * 0.004);
}
function updateCamera(dt, indoor) {
  const fov = CAM.fp ? 68 : 52;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = damp(camera.fov, fov, 8, dt); camera.updateProjectionMatrix(); }
  if (CAM.fp) { updateFirstPerson(dt); return; }
  CAM.pivot.x = damp(CAM.pivot.x, P.pos.x, 14, dt);
  CAM.pivot.z = damp(CAM.pivot.z, P.pos.z, 14, dt);
  CAM.pivot.y = damp(CAM.pivot.y, P.pos.y + 1.5, 9, dt);
  const cp = Math.cos(CAM.pitch), sp = Math.sin(CAM.pitch);
  const look = lookV.set(-Math.sin(CAM.yaw) * cp, sp, -Math.cos(CAM.yaw) * cp);
  camRight.set(Math.cos(CAM.yaw), 0, -Math.sin(CAM.yaw));
  const dist = indoor ? Math.min(CAM.dist, 3.2) : CAM.dist;
  const shoulder = indoor ? 0.55 : CAM.shoulder;
  const from = tmp2.copy(CAM.pivot);
  // shoulder offset first, then pull back: probe both legs (buildings only)
  const side = camSide.copy(from).addScaledVector(camRight, shoulder);
  const f1 = physics.cast(from, side, 0.2);
  CAM.sideFrac = f1 < CAM.sideFrac ? damp(CAM.sideFrac, f1, 25, dt) : damp(CAM.sideFrac, f1, 2.5, dt);
  side.lerpVectors(from, side, CAM.sideFrac);
  const back = camBack.copy(side).addScaledVector(look, -dist);
  const f2 = physics.cast(side, back, 0.2);
  // pull in fast (never through a wall), ease back out slowly
  // ease in toward an occluder (no single-frame jumps when a wall edge slides
  // into the line of sight); only snap if the lens itself would sit inside a wall
  CAM.curFrac = f2 < CAM.curFrac ? damp(CAM.curFrac, f2, 10, dt) : damp(CAM.curFrac, f2, 2.2, dt);
  camTarget.lerpVectors(side, back, CAM.curFrac);
  if (CAM.curFrac > f2 && physics.blocked(camTarget.x, camTarget.y, camTarget.z, 0.12, true)) {
    CAM.curFrac = f2; CAM.snaps = (CAM.snaps || 0) + 1;
    camTarget.lerpVectors(side, back, CAM.curFrac);
  }
  // terrain: smooth clamp (sampled over a small footprint so bumps don't jolt)
  const gh = Math.max(
    terrainHeight(camTarget.x, camTarget.z),
    terrainHeight(camTarget.x + 0.6, camTarget.z), terrainHeight(camTarget.x - 0.6, camTarget.z),
    terrainHeight(camTarget.x, camTarget.z + 0.6), terrainHeight(camTarget.x, camTarget.z - 0.6),
  ) + 0.4;
  CAM.groundLift = damp(CAM.groundLift || 0, Math.max(0, gh - camTarget.y), 8, dt);
  camTarget.y += CAM.groundLift;
  CAM.pos.copy(camTarget);
  camera.position.copy(CAM.pos);
  camera.lookAt(lookAtV.copy(CAM.pos).add(look));
  if (CAM.shake > 0) {
    const k = CAM.shake * CAM.shake * 0.12;
    camera.position.x += (Math.random() - 0.5) * k; camera.position.y += (Math.random() - 0.5) * k;
    camera.rotateZ((Math.random() - 0.5) * k * 0.4);
    CAM.shake = Math.max(0, CAM.shake - dt * 2.2);
  }
}

// cinematic title camera
function updateTitleCamera(dt) {
  const t = time * 0.035;
  CAM.yaw = 0.1 + Math.sin(t) * 0.06;
  CAM.pitch = 0.07 + Math.sin(t * 0.7) * 0.02;
  updateCamera(dt, false);
}

// ------------------------------------------------------------------ frame
const clock = new THREE.Clock();
const TIME_SCALE = Math.min(4, +params.get('ts') || 1); // for automated tests only
const stats = { tri: 0, calls: 0 };
let fpsAcc = 0, fpsFrames = 0, slowStreak = 0;
const ambientCol = new THREE.Color();

function frame() {
  requestAnimationFrame(frame);
  let dt = Math.min(clock.getDelta(), 1 / 20) * TIME_SCALE;
  if (state === 'paused' || state === 'loading') dt = state === 'paused' ? 0 : dt;
  time += dt;
  G.uTime.value = time;
  G.uAccum.value = Math.min(0.65, Math.max(G.uAccum.value, 0.12 + time / 900));

  if (input.pressed('Escape') || input.pressed('LockLost')) {
    if (state === 'play') setPaused(true);
    else if (state === 'paused' && input.pressed('Escape')) setPaused(false);
    else if (state === 'reading') closeNote();
  }
  if (state === 'reading' && (input.pressed('KeyE') || input.pressed('Space'))) closeNote();
  else if (state === 'talk') {
    if (input.pressed('KeyE') || input.pressed('Space') || input.pressed('Enter')) story.talkInput('next');
    for (const [k, n] of [['Digit1', 0], ['Digit2', 1], ['Digit3', 2]]) if (input.pressed(k)) story.talkInput('choice', n);
  }
  else if (state === 'journal' && (input.pressed('KeyJ') || input.pressed('Escape') || input.pressed('KeyE'))) closeJournal();
  else if (state === 'play' && input.pressed('KeyJ')) openJournal();
  else if (state === 'map' && (input.pressed('KeyM') || input.pressed('Escape') || input.pressed('KeyE'))) closeMap();
  else if (state === 'play' && input.pressed('KeyM')) openMap();
  if (state === 'paused' && input.pressed('KeyE')) { /* ignore */ }

  updateWeather(dt);
  updateWind(dt);
  let indoor = false;
  if (state === 'play' || state === 'reading' || state === 'journal' || state === 'map' || state === 'paused' || state === 'sleeping' || state === 'talk' || state === 'down') {
    if (state === 'sleeping') updateSleep(dt);
    if (state === 'down') updateDown(dt);
    indoor = updatePlayer(dt);
    updateCamera(dt, indoor);
    checkFaint(dt, indoor);
    const co = window.__camOverride;
    if (co) { camera.position.set(co[0], co[1], co[2]); camera.lookAt(co[3], co[4], co[5]); }
  } else if (state === 'faint') {
    updateFaint(dt);
    indoor = FAINT.t > 16.6 && isIndoor(P.pos);
  } else {
    hero.root.position.copy(P.pos);
    hero.root.position.y -= 0.14;
    hero.root.rotation.y = P.heading;
    hero.update(dt, bodyArgs({ speed: 0, grounded: true, vy: 0, turnRate: 0, gust: W.gust, time, landVy: 0 }, false, 99, 0));
    if (state === 'intro') updateIntro(dt);
    else updateTitleCamera(dt);
  }

  if (dt > 0) {
    updateBody(dt, indoor);
    cloak.update(dt, time, cloakWind.set(W.vec.x, W.vec.y).multiplyScalar(indoor ? 0.03 : 0.45), indoor ? 0 : W.gust, hero.root.position.y, BODY.snowRate);
  }
  settlement.update(dt, time, P.pos);
  if (dt > 0 && deer.group.visible && !DRIVE.on) deer.update(dt, time, P.pos, audio, atmo);
  // light flicker
  for (const l of settlement.lights) {
    const f = l.fire ? (Math.sin(time * 13) * 0.4 + Math.sin(time * 7.3 + 1) * 0.35 + Math.random() * 0.25) : Math.sin(time * 3 + l.base) * 0.5 + Math.random() * 0.2;
    l.light.intensity = l.base * (1 + f * l.flicker);
  }

  // shadow camera follows the player, snapped to texels to avoid shimmer
  const focus = state === 'play' || state === 'paused' ? P.pos : P.pos;
  const texel = (SC * 2) / key.shadow.mapSize.x;
  const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
  key.target.position.set(fx, focus.y, fz - 12);
  key.position.set(fx, focus.y, fz - 12).addScaledVector(keyDir, 90);
  sky.position.copy(camera.position);
  G.uPlayer.value.set(P.pos.x, P.pos.y + 1.0, P.pos.z);

  const ambient = indoor ? 0.75 : 1;
  atmo.update(dt, time, camera, W.vec, W.gust, ipH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))), ambient, P.pos, FOG);

  // grading / fades
  warmth = Math.max(0, warmth - dt * 0.05);
  post.uniforms.uWarm.value = damp(post.uniforms.uWarm.value, indoor ? 0.45 : warmth * 0.3, 2, dt);
  const fadeTarget = state === 'loading' || state === 'gate' ? 0 : state === 'intro' ? INTRO.fade : state === 'sleeping' ? SLEEP.fade : state === 'down' ? (DOWN.t < 2.3 ? 0 : 1) : 1;
  post.uniforms.uLid.value = state === 'faint' ? FAINT.lid : 0;
  post.uniforms.uDaze.value = state === 'faint' ? FAINT.daze : 0;
  if (state === 'faint') post.uniforms.uFade.value = damp(post.uniforms.uFade.value, FAINT.fade, 5, dt);
  else post.uniforms.uFade.value = state === 'intro' && INTRO.t > 11.2 && INTRO.t < 12.3
    ? damp(post.uniforms.uFade.value, fadeTarget, 6, dt)
    : damp(post.uniforms.uFade.value, fadeTarget, state === 'intro' ? 0.55 : 2, dt);
  post.uniforms.uExposure.value = indoor ? 1.05 : 1.12;

  updateClockUI();
  updateMini(dt);
  if (state === 'play' || state === 'down' || state === 'talk') combat.update(dt, time, P, P.heading, hero.handLanGlow);
  story.update(dt, state);
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) ui.toast.classList.remove('on'); }

  audio.update(dt, {
    gust: W.gust, windSpeed: W.vec.length(), indoor: indoor ? 1 : 0, time, storm: weather.storm, region: world.regionNow() || 'home',
    fireDist: settlement.fireDist(P.pos),
    nearCabin: settlement.nearHouse(P.pos) < 12,
  });

  wildlife.update(dt, time, P.pos, camera, state !== 'sleeping');
  updateCheckpoint(dt);
  if (state === 'play' || state === 'down' || state === 'talk' || state === 'map' || state === 'journal') pack.update(state === 'play' || state === 'down' ? dt : 0, time);
  forest.update(P.pos, camera);
  world.update(P.pos, dt);
  // far out in the world the border country's own clutter is lost in the snow: stop drawing it
  {
    // (past ~3/4 of the draw distance ground-level things are fully in the haze)
    const farHome = Math.hypot(P.pos.x - LAYOUT.center.x, P.pos.z - LAYOUT.center.z) > 250 + Q.drawR * 0.75;
    if (farHome !== HOMEVIS.far) {
      HOMEVIS.far = farHome;
      props.group.visible = settlement.group.visible = !farHome;
      const sg = scene.getObjectByName('story'); if (sg) sg.visible = !farHome;
    }
    // and piece by piece: a chunk of it (or a house) is drawn only while some of it is inside that distance
    if (!farHome && ++HOMEVIS.n % 12 === 0) {
      if (!HOMEVIS.list) {
        HOMEVIS.list = [];
        const box = new THREE.Box3();
        for (const c of [...props.group.children, ...settlement.group.children]) {
          if (c.isLight) continue;
          let b;
          if (c.isInstancedMesh) { c.computeBoundingSphere(); b = c.boundingSphere.clone(); }
          else { box.setFromObject(c); if (box.isEmpty()) continue; b = box.getBoundingSphere(new THREE.Sphere()); }
          HOMEVIS.list.push([c, b]);
        }
      }
      const lim = Q.drawR * 0.75;
      for (const [c, b] of HOMEVIS.list) c.visible = Math.hypot(b.center.x - P.pos.x, b.center.z - P.pos.z) - b.radius < lim;
    }
  }
  if (terrain.lastP && Math.hypot(P.pos.x - terrain.lastP.x, P.pos.z - terrain.lastP.z) > 90) { terrain.prime(P.pos); forest.prime(P.pos.x, P.pos.z); } else terrain.update(P.pos, state === 'play' ? 2.5 : 12);
  terrain.lastP = { x: P.pos.x, z: P.pos.z };
  deep.update(dt, P.pos, 1 / 600 + weather.storm * weather.storm / 30);
  camera.updateMatrixWorld();
  lake.update(renderer, scene, camera, ipW, ipH, FOG, weather.storm);
  renderer.setRenderTarget(rt);
  renderer.render(scene, camera);
  stats.tri = renderer.info.render.triangles; stats.calls = renderer.info.render.calls;
  renderer.setRenderTarget(null);
  renderer.render(postScene, postCam);
  input.endFrame();

  // adaptive resolution: if we're slow for a while, render fewer pixels
  fpsAcc += clock.elapsedTime ? dt : 0; fpsFrames++;
  if (fpsAcc > 2) {
    const fps = fpsFrames / fpsAcc;
    if (ui.fps && params.has('fps')) ui.fps.textContent = `${fps.toFixed(0)} fps · ${ipW}×${ipH}`;
    if (state === 'play' && fps < Q.slowFps && !params.has('noadapt')) { slowStreak++; if (slowStreak >= 2 && dynBoost < Q.maxBoost) { dynBoost += 0.2; resize(); slowStreak = 0; } }
    else slowStreak = 0;
    fpsAcc = 0; fpsFrames = 0;
  }
}

// warm up shaders behind the loading screen, then reveal the title
// the lake's mirror pass draws only what shows in a reflection: not the ground clutter, the deep
// snow or the falling flakes (layer 1 is seen by the main camera and the shadow camera only)
camera.layers.enable(1); key.shadow.camera.layers.enable(1);
for (const o of [props.group, deep.mesh]) o.traverse((c) => c.layers.set(1));
scene.traverse((o) => { if (o.isPoints) o.layers.set(1); });
// Warm-up behind the loading screen: every place in the world is built (hidden), then every
// shader the journey will need is compiled at once, in parallel where the browser can, so that
// nothing has to be built or compiled on the road (on Macs a single late shader is a freeze).
async function warmUp() {
  // let the world-generation workers grow everything in sight before the curtain lifts,
  // so the far forest and the ground out to the haze are already standing
  const tw = performance.now();
  if (genPool.dead) forest.prime(P.pos.x, P.pos.z, forest.farR); // no workers: grow it here, once
  while (performance.now() - tw < 8000 && (forest.pendingWithin(P.pos.x, P.pos.z, forest.farR) > 0 || terrain.busy > 0)) {
    forest.update(P.pos, camera);
    terrain.update(P.pos, 12);
    await new Promise((r) => setTimeout(r, 8));
  }
  forest.update(P.pos, camera);
  world.buildAll();
  const lit = new Set(); scene.traverseVisible((o) => { if (o.isLight) lit.add(o); });
  const forced = [];
  scene.traverse((o) => { if (!o.visible && !o.isLight) { o.visible = true; forced.push(o); } });
  const dimmed = []; scene.traverse((o) => { if (o.isLight && o.visible && !lit.has(o)) { o.visible = false; dimmed.push(o); } });
  // compile for the target the scene is really drawn into (linear colour, not the screen's sRGB:
  // compiling for the screen gave every shader the wrong key, and they were all built again later)
  renderer.setRenderTarget(rt);
  try {
    if (renderer.compileAsync) await renderer.compileAsync(scene, camera); else renderer.compile(scene, camera);
    // one hidden frame with everything showing: builds the shadow-pass variants as well
    renderer.setRenderTarget(rt);
    renderer.render(scene, camera);
  } catch (e) { console.warn('warm-up', e); }
  renderer.setRenderTarget(null);
  for (const o of forced) o.visible = false;
  for (const o of dimmed) o.visible = true;
  renderer.compile(postScene, postCam);
}
requestAnimationFrame(async () => {
  await warmUp();
  updateTitleCamera(0.016);
  clock.getDelta();
  if (params.has('skipintro')) { state = 'gate'; begin(); }
  else {
    state = 'gate';
    ui.loading.classList.add('gate');
    const chap = story.canContinue ? story.chapterLabel : 'a story of the border country of Eirn';
    ui.loading.innerHTML = `<h1 class="h">The Last Winter</h1><div class="chap">${chap}</div>` + (story.canContinue
      ? '<div class="t">CLICK TO CONTINUE</div><div class="s">sound on · headphones recommended</div><button id="newGame" class="s">begin the journey again</button>'
      : '<div class="t">CLICK TO ENTER</div><div class="s">sound on · headphones recommended</div>');
    const ng = document.getElementById('newGame');
    if (ng) ng.addEventListener('click', (e) => { e.stopPropagation(); startOver(); });
  }
  frame();
});

// debug hooks for automated testing
window.__game = { simTime: () => time, saveGame, quests, checkpoint, pack, HOMEVIS, MANTLE, CROUCH, SENSE, DRIVE, startDrive, stopDrive, world, terrain, forest, combat, setTut, cmap, openMap, story, openJournal, continueGame, wildlife, showDeer, FAINT, startFaint, stranger, lake, deer, deep, CLOCK, startSleep, SLEEP, stats, P, CAM, weather, BODY, cloak, INTRO, startIntro, settlement, scene, hero, atmo, get state() { return state; }, begin, setPaused, physics, camera, renderer, input };
