// The wider world beyond the border country: the places on the old roads (farms, camps,
// lodges, ruins, shrines), the frozen rivers and lakes, and the ground clutter of every
// region (boulders, fallen trees, stumps, dry grass). Places are built from the same
// joinery as the houses at home (cabin.js kit) when you come within sight of them;
// the clutter is grown sector by sector and gathered into a few instanced meshes
// around you.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { mulberry32, vnoise, clamp, lerp, smoothstep } from './util.js?v=1796937818';
import {
  terrainHeight, terrainNormal, keepClear, roadDist, riverAt, riverLevel, lakeDistWorld, lakeShorePoint, forestDensity,
  plainsMask, mountainMask, wildsMask, ruinsMask, regionAt, REGION_NAMES, PLACES, LAKES, RIVERS, ROADS, WORLD, HOME_R, LAYOUT,
} from './terrain.js?v=1796937818';
import { rockGeometry, crossQuad } from './props.js?v=1796937818';
import { addWind, addLodFade } from './shaders.js?v=1796937818';
import { NOTES, ENTRIES } from './story.js?v=1796937818';

// ------------------------------------------------------------------ what is written out there
Object.assign(NOTES, {
  ferry: ['Ferry log, Ashen crossing. Kept by T.',
    'River froze on the ninth. No crossings since. The rope is iced to the posts and I have stopped chipping it free.',
    'A man came down the east road asking for the pass. I told him the gate has been shut since Odran\'s grandfather and that nothing goes up that road but wolves and cartographers. He laughed at the word cartographer. I did not.',
    'Going up to Stillwater to fish through the ice while the weather holds. If the bell at Hollow rings again, someone come and tell me.',
    '— Tovin'],
  stillwater: ['Scratched into the doorframe, low, at a child\'s height:',
    'M + E',
    'and under it, newer, in a man\'s hand:',
    'I kept the hut for them. Nobody asked me to. — T.'],
  harrow: ['Harrow Farm. Tally of the winter.',
    'Hay for the beasts until the turn of the year, if the snow stops. It has not stopped.',
    'Since the longest night my wife has not said a word. She sits at the window and looks north. The children too. I talk for all of us now, to the cows mostly.',
    'If you are reading this, take what you need from the barn. Leave the door shut behind you. Something walks the field at night and it does not leave tracks.',
    '— Haldor Harrow'],
  caravan: ['Ledger of the Merrow Company, last page.',
    'Twelve wagons out of the south. Nine now. The horses will not go north of the stones, and we cannot make them.',
    'Furs, salt, lamp oil, a crate for the king\'s steward at the pass sealed with his own seal. We are not to open it. Bors opened it. It is full of snow, packed hard, and it does not melt by the fire.',
    'We go back south at first light. — Ilse Merrow'],
  woodcutter: ['Lodge rules, burnt into the lintel:',
    'Keep the stove fed. Leave dry wood for the next one.',
    'Do not answer a knock after dark. Whoever needs in will still need in at dawn.',
    'Do not walk the north road alone past the Grey Hand.',
    '— the Woodcutters of Eirn'],
  deadcamp: ['Survey of the Northern Pass. Fourth camp. My hand.',
    'Nine of us. Rowan has the dogs; the boy has the maps and he draws better than I ever did.',
    'Odran wants the Heart found and carried down. He says it is a stone, blue as deep ice, that the winters come out of, and that a king who holds it can tell the snow when to stop.',
    'The gate will not open from this side. The boy found a way over the east shoulder. Tomorrow, if the weather allows.',
    'Mira should not have followed us up. She did. She is asleep in my coat as I write. Tomorrow I send her down with Rowan.',
    '— A. Vael, Royal Cartographer'],
  gate: ['Carved deep into the lintel of the gate, half filled with ice:',
    'BY ORDER OF ODRAN, FIRST OF THAT NAME:',
    'WHAT SLEEPS BEYOND IS NOT TO BE WOKEN.',
    'THE GATE IS NOT TO BE OPENED. THE BELL IS TO BE RUNG ON THE LONGEST NIGHT, EVERY YEAR, FOR EVER.',
    'Under it, scratched with a knife: the bell did not ring.'],
  witch: ['On the table, weighed down with a cup of something that has frozen solid:',
    'You came anyway. They always do.',
    'The Heart is not a stone, cartographer. It is a winter that was put to sleep, and the bell is its lullaby. Eleven years ago someone carried a child up to it. The child is still there, and the child is not asleep.',
    'Your sister writes a good hand for a girl of eleven winters. She has had a long time to practise.',
    '— the woman who lives here'],
  crypt: ['On the lid of the largest tomb, under the frost:',
    'HERE LIES ODRAN THE FIRST, WHO BOUND THE WINTER.',
    'HE GAVE ONE CHILD OF EIRN TO KEEP IT. EVERY HUNDRED YEARS ANOTHER IS ASKED.',
    'There are names along the rim. The last of them is newer than the rest, and the letters are not yet weathered: MIRA.'],
});
Object.assign(ENTRIES, {
  n_ferry: { title: 'The ferryman', text: 'Tovin kept the Ashen crossing. His hut is cold, his log says he went to fish at Stillwater. He wrote that nothing goes up the north road but wolves and cartographers, and he did not laugh at the word.' },
  n_stillwater: { title: 'Stillwater', text: 'In the fishing hut at Stillwater, low on the doorframe: M + E. We were here, Mira and I. Someone kept the hut for us.' },
  n_harrow: { title: 'Harrow Farm', text: 'At Harrow, the same silence as Hollow. The farmer talks to his cows because his wife and children will not talk to him. Something walks the field at night without leaving tracks.' },
  n_caravan: { title: 'The lost caravan', text: 'A merchant company turned back at the standing stones. They carried a sealed crate to the king\'s steward at the pass: packed full of snow that does not melt by the fire.' },
  n_woodcutter: { title: 'The woodcutters\' lodge', text: 'Lodge rules: keep the stove fed, leave dry wood, do not answer a knock after dark, do not walk past the Grey Hand alone.' },
  n_deadcamp: { title: 'My father\'s hand', text: 'The fourth camp of the survey. My father\'s writing. Odran sent us for the Heart of Winter, "a stone blue as deep ice that the winters come out of". Mira followed us up. He meant to send her down with Rowan.' },
  n_gate: { title: 'Odran\'s Gate', text: 'The gate across the pass is not to be opened, and the bell at Hollow is to be rung on the longest night, every year, for ever. Someone has scratched under it: the bell did not ring.' },
  n_witch: { title: 'The woman in the Wilds', text: 'She knew I was coming. The Heart is not a stone but a winter put to sleep, and the bell is its lullaby. Eleven years ago a child was carried up to it.' },
  n_crypt: { title: 'The Barrow of Kings', text: 'Odran the First bound the winter and gave one child of Eirn to keep it. Every hundred years another is asked. The last name on the rim of his tomb is Mira.' },
  thread: { title: 'Red thread', text: 'Mira\'s red mittens unravelled into a thread she tied to things so she could find her way back. I have been finding pieces of it, out in the white, in places I do not remember going.' },
});

// ------------------------------------------------------------------ helpers
function boxUV(geo, w, h, d, density) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] * density, uv.getY(i) * dims[f][1] * density); }
  return geo;
}
const faceTo = (fx, fz, tx, tz) => Math.atan2(tx - fx, tz - fz); // rotation that turns local +z toward a point

export function buildWorld(ctx) {
  const { T, physics, settlement, atmo, quality, lake, scene } = ctx;
  const kit = settlement.kit;
  const M = kit.M;
  const L = (o) => new THREE.MeshLambertMaterial(o);
  const MW = {
    stone: M.stone,
    stoneDark: L({ color: '#8e96a2', map: T.stone }),
    stoneOld: L({ color: '#b5b3a8', map: T.stone }),
    canvas: L({ color: '#a39882', map: T.fabric }),
    canvasDark: L({ color: '#6d6556', map: T.fabric }),
    red: L({ color: '#b3301c', map: T.fabric, emissive: '#2a0602' }),
    bone: L({ color: '#d9d2bf' }),
    hay: L({ color: '#e6cf94', map: T.fur }),
    rune: new THREE.MeshBasicMaterial({ color: new THREE.Color('#9fd8ff').multiplyScalar(1.5) }),
    black: M.black,
    wheel: L({ color: '#5a4636', map: T.planks }),
  };
  const group = new THREE.Group();
  group.name = 'world';
  const store = (() => { try { return JSON.parse(localStorage.getItem('lw.world') || '{}'); } catch (e) { return {}; } })();
  store.found ||= []; store.threads ||= [];
  const save = () => { try { localStorage.setItem('lw.world', JSON.stringify(store)); } catch (e) { /* private mode */ } };

  // ============================================================== frozen lakes and rivers
  {
    const pos = [], col = [], uv = [], idx = [];
    const push = (x, y, z, snow) => {
      const s = clamp(snow, 0, 1);
      pos.push(x, y, z); col.push(lerp(0.46, 0.95, s), lerp(0.6, 0.97, s), lerp(0.7, 1.0, s)); uv.push(x / 9, z / 9);
      return pos.length / 3 - 1;
    };
    const streak = (x, z) => smoothstep(0.5, 0.7, vnoise(x * 0.03 + z * 0.012, z * 0.045 - x * 0.01) * 0.7 + vnoise(x * 0.15, z * 0.15) * 0.3);
    for (const Lk of LAKES) {
      const NA = 120, NR = 10, rows = [];
      for (let i = 0; i <= NA; i++) {
        const a = (i / NA) * Math.PI * 2, row = [];
        for (let j = 0; j <= NR; j++) {
          const e = 0.02 + (j / NR) * 0.98;
          const [x, z] = lakeShorePoint(Lk, a, e);
          row.push(push(x, Lk.y + 0.04, z, streak(x, z) + smoothstep(0.8, 1, e) * 0.7));
        }
        rows.push(row);
      }
      for (let i = 0; i < NA; i++) for (let j = 0; j < NR; j++) { const a = rows[i][j], b = rows[i + 1][j], c = rows[i][j + 1], d = rows[i + 1][j + 1]; idx.push(a, c, b, b, c, d); }
    }
    for (const R of RIVERS) {
      const n = Math.ceil(R.L / 4), w = R.w - 0.15;
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const s = (i / n) * R.L, [x, z] = R.at(s), [x2, z2] = R.at(Math.min(R.L, s + 2)), [x0, z0] = R.at(Math.max(0, s - 2));
        let dx = x2 - x0, dz = z2 - z0; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const y = riverLevel(R, s) + 0.04;
        const wl = w * (0.9 + vnoise(s * 0.05, R.w) * 0.2);
        const a = push(x - dz * wl, y, z + dx * wl, streak(x, z) + 0.25), b = push(x + dz * wl, y, z - dx * wl, streak(x + 3, z) + 0.25);
        if (prev) idx.push(prev[0], a, prev[1], prev[1], a, b);
        prev = [a, b];
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const ice = new THREE.Mesh(g, lake.iceMat);
    ice.receiveShadow = true;
    group.add(ice);
  }

  // ============================================================== places
  const interact = settlement.interact;
  const worldInteract = (o) => { interact.push(o); return o; };
  const readNote = (key, label, pos) => worldInteract({ id: 'note', note: key, label, pos, radius: 1.6 });
  const halos = [];
  const smokes = [];
  const sites = [];

  // a site: a frame at a place's levelled ground, with local helpers for meshes and colliders
  function makeSite(x, z, rot, y = terrainHeight(x, z)) {
    const g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = rot;
    const c = Math.cos(rot), s = Math.sin(rot);
    const W = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    const S = {
      g, x, y, z, rot, W,
      gy(lx, lz) { const [wx, wz] = W(lx, lz); return terrainHeight(wx, wz) - y; },
      add(geo, mat, lx, ly, lz, ry = 0, rx = 0, rz = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(lx, ly, lz); m.rotation.set(rx, ry, rz); m.castShadow = true; m.receiveShadow = true; g.add(m); return m; },
      box(w, h, d, mat, lx, ly, lz, ry = 0, dens = 1.4) { return S.add(boxUV(new THREE.BoxGeometry(w, h, d), w, h, d, dens), mat, lx, ly, lz, ry); },
      cyl(r0, r1, h, mat, lx, ly, lz, seg = 8) { return S.add(new THREE.CylinderGeometry(r0, r1, h, seg), mat, lx, ly, lz); },
      solid(lx, lz, hx, hz, ry = 0, top = 100, bottom = -100) { const [wx, wz] = W(lx, lz); return physics.addBox(wx, wz, hx, hz, rot + ry, bottom === -100 ? -100 : y + bottom, top === 100 ? 100 : y + top); },
      post(lx, lz, r) { const [wx, wz] = W(lx, lz); physics.addCircle(wx, wz, r); },
      plat(lx, lz, hx, hz, top, ry = 0) { const [wx, wz] = W(lx, lz); physics.addPlatform(wx, wz, hx, hz, rot + ry, y + top); },
      world(lx, ly, lz) { const [wx, wz] = W(lx, lz); return new THREE.Vector3(wx, y + ly, wz); },
      halo(lx, ly, lz, size = 1.3, color = '#ffb55e', strength = 0.4, flicker = true) { halos.push(atmo.addHalo({ pos: S.world(lx, ly, lz), size, color, strength, flicker })); },
      smoke(lx, ly, lz, rate = 0.7) { smokes.push(atmo.addSmoke({ pos: S.world(lx, ly, lz), rate })); },
      fire(lx, lz, label = 'Warm your hands at the fire') {
        const p = S.world(lx, 0.3, lz);
        kit.fires.push(p);
        worldInteract({ id: 'fire', label, pos: S.world(lx + 0.9, 0.9, lz), radius: 1.8 });
      },
      // a stone circle, embers and charred logs; lit or long dead
      firePit(lx, lz, lit) {
        for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; S.add(new THREE.DodecahedronGeometry(0.16 + (i % 3) * 0.04, 0), MW.stoneDark, lx + Math.cos(a) * 0.62, S.gy(lx, lz) + 0.07, lz + Math.sin(a) * 0.62, i, i * 2); }
        for (let i = 0; i < 3; i++) { const l = S.add(kit.logGeo(0.9, 0.07, 6), lit ? M.dark : M.black, lx, S.gy(lx, lz) + 0.1, lz, i * 2.1, 0, Math.PI / 2 - 0.15); void l; }
        if (lit) {
          const f = S.add(new THREE.ConeGeometry(0.22, 0.6, 6), M.flame, lx, S.gy(lx, lz) + 0.35, lz); f.castShadow = false; f.userData.live = true;
          const fc = S.add(new THREE.ConeGeometry(0.12, 0.4, 6), M.flameCore, lx, S.gy(lx, lz) + 0.28, lz); fc.castShadow = false; fc.userData.live = true;
          kit.flames.push({ mesh: f, base: [1, 1, 1], speed: 7 + Math.random() * 3, phase: Math.random() * 6 }, { mesh: fc, base: [1, 1, 1], speed: 9, phase: 1 });
          S.halo(lx, S.gy(lx, lz) + 0.5, lz, 3.2, '#ff8a3c', 0.55, true);
          S.fire(lx, lz);
        } else S.box(0.9, 0.04, 0.9, M.snowShade, lx, S.gy(lx, lz) + 0.02, lz);
      },
      // one of Mira's red threads, tied to whatever is at hand
      thread(lx, ly, lz, id) {
        if (store.threads.includes(id)) return;
        const m = S.add(new THREE.BoxGeometry(0.05, 0.42, 0.02), MW.red, lx, ly - 0.2, lz, 0.4, 0, 0.12);
        const m2 = S.add(new THREE.BoxGeometry(0.05, 0.3, 0.02), MW.red, lx + 0.05, ly - 0.15, lz, -0.3, 0, -0.2);
        m.userData.live = m2.userData.live = true;
        const it = worldInteract({
          id: 'world', label: 'A red thread', pos: S.world(lx, ly - 0.3, lz), radius: 1.7, act() {
            if (store.threads.includes(id)) return;
            store.threads.push(id); save();
            m.visible = m2.visible = false;
            const i = interact.indexOf(it); if (i >= 0) interact.splice(i, 1);
            ctx.story.add('thread');
            ctx.toast(store.threads.length >= THREAD_IDS.length ? 'The last piece of red thread. All of it, wound around your fingers. It leads north.' : `A piece of red wool, knotted tight. Mira's. (${store.threads.length} of ${THREAD_IDS.length})`, 5);
          },
        });
      },
    };
    group.add(g);
    return S;
  }
  const THREAD_IDS = ['t_ferry', 't_stillwater', 't_harrow', 't_shelter', 't_deadcamp', 't_hand', 't_circle', 't_gate', 't_obelisk'];

  // a house placed from the cabin kit, at a world spot, with its own group
  function placeHouse(opts, x, z, rot, into) {
    const h = kit.house(opts);
    const y = terrainHeight(x, z);
    h.root.position.set(x, y, z); h.root.rotation.y = rot;
    h.root.userData.house = true;
    into.add(h.root);
    h.root.updateMatrixWorld(true);
    return { h, y, spot: { x, z, rot } };
  }
  // an enterable house: door, colliders, interior (izba with stove, or a plain shed room)
  function enterable(P, kind, decorate) {
    const { h, y, spot } = P;
    const door = h.door;
    let inside;
    if (kind === 'izba') {
      inside = kit.izba(h);
      for (const f of inside.flames) kit.flames.push(f);
    } else inside = kit.shed(h);
    kit.makeDoor(h, spot, y, door);
    for (const b of inside.colliders) kit.localBox(h, spot, b[0], b[1], b[2], b[3], -10, y + h.FL + b[4]);
    const interior = settlement.interiors.length - 1;
    if (decorate) decorate(h, inside);
    const tw = (v) => kit.toWorld(h, v);
    if (inside.firePos) {
      kit.houses.push({ center: tw(new THREE.Vector3(0, h.FL + 1, 0)), interior, fire: tw(inside.firePos.clone().add(new THREE.Vector3(0.6, 0.2, 0))), fireBase: 6, lamp: tw(inside.lampPos), lampBase: 3.4 });
      kit.fires.push(tw(inside.firePos));
      worldInteract({ id: 'fire', label: 'Warm your hands at the stove', pos: tw(inside.firePos.clone().add(new THREE.Vector3(0.8, 0, 0))), radius: 1.6 });
      if (inside.bedPos) worldInteract({ id: 'bed', label: 'Sleep until morning', pos: tw(inside.bedPos), radius: 1.4 });
    } else {
      kit.houses.push({ center: tw(new THREE.Vector3(0, h.FL + 1, 0)), interior, fire: null, fireBase: 0, lamp: tw(inside.lampPos), lampBase: 2.6 });
    }
    for (const hh of h.halos) halos.push(atmo.addHalo({ ...hh, pos: tw(hh.pos) }));
    if (h.chimneyTop && P.smoke !== false) smokes.push(atmo.addSmoke({ pos: tw(h.chimneyTop), rate: 0.7 }));
    kit.bakeStatic(h.stat);
    return { inside, tw };
  }
  // a closed building: one solid block
  function closed(P) {
    const { h, spot, y } = P;
    kit.localBox(h, spot, 0, 0, h.W / 2 + 0.25, h.D / 2 + 0.25, -10, y + h.WT + h.RH + 1);
    for (const hh of h.halos) halos.push(atmo.addHalo({ ...hh, pos: kit.toWorld(h, hh.pos) }));
    if (h.chimneyTop) smokes.push(atmo.addSmoke({ pos: kit.toWorld(h, h.chimneyTop), rate: 0.5 }));
    kit.bakeStatic(h.stat);
  }
  // a porch: landing, steps, optional canopy
  function porch(P, w, canopy = true) {
    const { h, spot, y } = P;
    const d = h.door, cx = (d.u0 + d.u1) / 2;
    h.box(w, 0.14, 1.2, M.planks, cx, h.FL - 0.07, h.D / 2 + 0.6, 1.4);
    h.box(w * 0.4, 0.04, 1.1, M.snowShade, cx, h.FL + 0.01, h.D / 2 + 0.6);
    kit.localPlatform(h, spot, cx, h.D / 2 + 0.6, w / 2, 0.62, y + h.FL);
    kit.addSteps(h, spot, y, cx, h.D / 2 + 1.42, Math.min(1.4, w - 0.2), 2);
    if (canopy) kit.addCanopy(h, spot, cx, h.D / 2 - 0.05, Math.min(2.4, w), 1.3, h.FL + 2.35);
  }
  // a spot near the place's centre that is clear of the road
  function clearSpot(p, need = 9, prefer = 0) {
    for (const r of [0, p.r * 0.35, p.r * 0.6, p.r * 0.8]) for (let k = 0; k < 12; k++) {
      const a = prefer + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6);
      const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
      if (roadDist(x, z) > need && lakeDistWorld(x, z) > 1.08 && !(riverAt(x, z) && riverAt(x, z).d < riverAt(x, z).w + need * 0.5)) return [x, z];
      if (r === 0) break;
    }
    return [p.x, p.z];
  }
  // the direction of the nearest road from a point (so doors face it)
  function roadBearing(x, z) {
    let best = 1e9, bx = x, bz = z + 1;
    for (const R of Object.values(ROADS)) {
      const q = { d: 0, s: 0 }; const d = R.dist(x, z, q);
      if (d < best) { best = d; [bx, bz] = R.at(q.s); }
    }
    return faceTo(x, z, bx, bz);
  }
  const rockGeos = [0, 1, 2, 3, 4, 5].map((i) => rockGeometry(700 + i * 17));
  const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  function rock(S, lx, lz, sc, sy = 1, seed = 0, solid = true) {
    const m = new THREE.Mesh(rockGeos[seed % rockGeos.length], rockMat);
    m.position.set(lx, S.gy(lx, lz) - sc * 0.2 * sy, lz); m.scale.set(sc, sc * sy, sc); m.rotation.y = seed * 1.7;
    m.castShadow = true; m.receiveShadow = true;
    S.g.add(m);
    if (solid && sc > 0.5) S.post(lx, lz, sc * 0.85);
    return m;
  }
  // a pine trunk with no needles left: carved trees, the thorn ring, the gallows of the Wilds
  function deadTrunk(S, lx, lz, H, r, seed) {
    const rng = mulberry32(seed);
    const g = new THREE.CylinderGeometry(r * 0.25, r, H, 8, 6);
    const pp = g.attributes.position;
    for (let i = 0; i < pp.count; i++) { const yy = pp.getY(i); pp.setX(i, pp.getX(i) + Math.sin(yy * 0.3 + seed) * 0.15); }
    g.computeVertexNormals();
    S.add(g, kit.M.log, lx, S.gy(lx, lz) + H / 2 - 0.2, lz);
    for (let k = 0; k < 6; k++) {
      const y = H * (0.35 + rng() * 0.55), l = 0.8 + rng() * 1.8, a = rng() * 6.28;
      const b = S.add(new THREE.CylinderGeometry(0.02, r * 0.25, l, 4), kit.M.log, lx + Math.cos(a) * l * 0.45, S.gy(lx, lz) + y, lz + Math.sin(a) * l * 0.45);
      b.rotation.set(0, -a, Math.PI / 2 - 0.5 - rng() * 0.4); b.rotation.order = 'YXZ';
    }
    S.post(lx, lz, r + 0.05);
  }

  const BUILD = {
    // ---------------------------------------------------------------- the Ashen crossing
    ferry(p) {
      const [hx, hz] = clearSpot(p, 9);
      const riv = riverAt(p.x, p.z);
      const rot = riv ? faceTo(hx, hz, ...riv.R.at(riv.s)) : roadBearing(hx, hz);
      const P = placeHouse({ seed: 41, W: 6.2, D: 5.4, WH: 2.3, RH: 1.6, interior: true, carved: false, door: null,
        openings: [{ wall: 'front', type: 'door', u0: -0.5, u1: 0.5, v0: 0, v1: 2.0 }, { wall: 'front', type: 'window', u0: 1.2, u1: 2.1, v0: 0.95, v1: 1.7, lit: false, shutters: true }, { wall: 'right', type: 'window', u0: -0.5, u1: 0.4, v0: 1.0, v1: 1.6, lit: false }] }, hx, hz, rot, siteGroup);
      P.h.door = { u0: -0.5, u1: 0.5, v0: 0, v1: 2.0 };
      porch(P, 1.6, false);
      P.smoke = false;
      const { tw } = enterable(P, 'izba', (h, inside) => {
        // the ferry rope coiled on the bench, an oar by the door
        h.box(0.1, 2.2, 0.16, M.planks, -h.W / 2 + 0.25, h.FL + 1.1, h.D / 2 - 0.4);
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 5, 12), M.rope); coil.rotation.x = Math.PI / 2; coil.position.set(h.W / 2 - 0.6, h.FL + 0.5, h.D / 2 - 0.7); h.stat.add(coil);
      });
      readNote('ferry', 'Read the ferry log', tw(new THREE.Vector3(1.6, P.h.FL + 0.9, -P.h.D / 2 + 0.6)));
      // jetty out to the river, and the ferry raft frozen in
      if (riv) {
        const S = makeSite(hx, hz, rot);
        const len = Math.max(6, Math.min(26, riv.d - riv.w + 4));
        for (let k = 0; k < len; k += 2.2) { S.box(2.0, 0.1, 2.0, M.planks, 0, S.gy(0, P.h.D / 2 + 3 + k) + 0.35, P.h.D / 2 + 3 + k, 0, 1.4); for (const sx of [-0.9, 0.9]) S.cyl(0.08, 0.1, 1.2, M.log, sx, S.gy(0, P.h.D / 2 + 3 + k) - 0.1, P.h.D / 2 + 3 + k); }
        for (const sx of [-1, 1]) { S.cyl(0.11, 0.13, 1.8, M.log, sx * 1.1, S.gy(sx * 1.1, P.h.D / 2 + 3 + len) + 0.7, P.h.D / 2 + 3 + len); S.post(sx * 1.1, P.h.D / 2 + 3 + len, 0.14); }
        const rz = P.h.D / 2 + 6 + len;
        S.box(3.2, 0.3, 4.6, M.planks, 0, S.gy(0, rz) + 0.12, rz, 0.06, 1.2);
        S.box(2.2, 0.1, 3.2, M.snow, 0.2, S.gy(0, rz) + 0.3, rz, 0.06);
        S.solid(0, rz, 1.6, 2.3, 0.06, 0.6);
        S.thread(1.1, S.gy(1.1, P.h.D / 2 + 3 + len) + 1.55, P.h.D / 2 + 3 + len, 't_ferry');
      }
    },
    // ---------------------------------------------------------------- Greyspire: a watchtower on its hill
    greyspire(p) {
      const S = makeSite(p.x, p.z, 0.7, p.y);
      const R = 3.4, H = 11, segs = 14;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        if (i === 0) continue; // the doorway
        const hh = H * (0.55 + 0.45 * vnoise(i * 0.9, 3)) - (i > 9 ? 3.5 : 0);
        const seg = S.box(1.7, hh, 0.9, MW.stoneOld, Math.sin(a) * R, hh / 2 - 0.3, Math.cos(a) * R, a, 1.0);
        void seg;
        const [wx, wz] = S.W(Math.sin(a) * R, Math.cos(a) * R);
        physics.addBox(wx, wz, 0.85, 0.45, S.rot + a, -100, 100);
      }
      // the lintel over the door, a ring of corbels, rubble inside and out
      S.box(1.9, 0.5, 1.0, MW.stoneOld, 0, 2.6, R, 0);
      for (let i = 0; i < 9; i++) rock(S, Math.sin(i * 2.1) * (1 + i * 0.25), Math.cos(i * 1.7) * (1 + i * 0.2), 0.35 + (i % 3) * 0.2, 0.7, i, false);
      for (let i = 0; i < 6; i++) rock(S, Math.sin(i * 1.3 + 1) * 6, Math.cos(i * 1.3 + 1) * 6.5, 0.4 + (i % 2) * 0.35, 0.6, i + 3);
      // a stair of fallen blocks winding up the inside to a broken landing: the lookout over the lakes
      for (let k = 0; k < 14; k++) {
        const a = Math.PI * 0.35 + k * 0.34, r = R - 1.15, top = 0.35 + k * 0.38;
        const lx = Math.sin(a) * r, lz = Math.cos(a) * r;
        S.box(1.3, top, 0.8, MW.stone, lx, top / 2, lz, a + Math.PI / 2, 1.2);
        S.plat(lx, lz, 0.62, 0.38, top, a + Math.PI / 2);
      }
      const la = Math.PI * 0.35 + 14 * 0.34, lt = 0.35 + 14 * 0.38, llx = Math.sin(la) * (R - 1.3), llz = Math.cos(la) * (R - 1.3);
      S.box(1.9, 0.3, 1.9, M.planks, llx, lt - 0.15, llz, la, 1.2);
      S.box(1.7, 0.05, 1.7, M.snow, llx, lt + 0.02, llz, la);
      S.plat(llx, llz, 0.95, 0.95, lt, la);
    },
    // ---------------------------------------------------------------- Stillwater Landing: the fishing hut on the shore
    stillwater(p) {
      const Lk = LAKES[0];
      const rot = faceTo(p.x, p.z, Lk.x, Lk.z);
      const P = placeHouse({ seed: 57, W: 4.6, D: 4.0, WH: 2.2, RH: 1.2, chimney: false, FL: 0.35, interior: true, icicles: true,
        openings: [{ wall: 'front', type: 'door', u0: -0.5, u1: 0.5, v0: 0, v1: 1.95 }, { wall: 'left', type: 'window', u0: -0.4, u1: 0.3, v0: 1.0, v1: 1.5, lit: true, dim: true }] }, p.x, p.z, rot, siteGroup);
      P.h.door = { u0: -0.5, u1: 0.5, v0: 0, v1: 1.95 };
      kit.addSteps(P.h, P.spot, P.y, 0, P.h.D / 2 + 0.25, 1.2, 1);
      const { tw } = enterable(P, 'shed', (h) => {
        // nets, a lantern, two pairs of small skates on a nail
        const net = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.1), M.rope); net.position.set(-h.W / 2 + 0.13, h.FL + 1.4, 0); net.rotation.y = Math.PI / 2; h.stat.add(net);
        for (const dz of [-0.15, 0.15]) h.box(0.05, 0.08, 0.32, M.metal, h.W / 2 - 0.14, h.FL + 1.3 + dz, -0.6);
      });
      readNote('stillwater', 'Look at the doorframe', tw(new THREE.Vector3(0.6, P.h.FL + 0.6, P.h.D / 2 + 0.1)));
      const S = makeSite(p.x, p.z, rot, P.y);
      // drying racks with fish, upturned boats, holes cut in the ice
      for (const sx of [-4.5, 4.8]) {
        for (const dz of [-1.2, 1.2]) { S.cyl(0.06, 0.07, 2.1, M.log, sx, 1.0, dz); S.post(sx, dz, 0.1); }
        S.cyl(0.04, 0.04, 2.6, M.log, sx, 2.0, 0).rotation.x = Math.PI / 2;
        for (let k = 0; k < 6; k++) S.box(0.06, 0.38, 0.12, M.dark, sx, 1.75, -1.0 + k * 0.4);
      }
      for (const [bx, bz, br] of [[-6, 4, 0.5], [6.5, 3.2, -0.3]]) {
        const hull = S.add(new THREE.CylinderGeometry(0.75, 0.75, 4.2, 10, 1, false, Math.PI / 2, Math.PI), M.planks, bx, S.gy(bx, bz) + 0.05, bz, br, Math.PI / 2, 0);
        hull.scale.set(1, 1, 0.55); S.solid(bx, bz, 0.8, 2.1, br, 1.0);
      }
      for (let k = 0; k < 5; k++) {
        const [hx, hz] = lakeShorePoint(Lk, Math.atan2(p.z - Lk.z, p.x - Lk.x) + (k - 2) * 0.06, 0.82 - (k % 2) * 0.06);
        const hole = new THREE.Mesh(new THREE.CircleGeometry(0.42, 10), M.glassDark);
        hole.rotation.x = -Math.PI / 2; hole.position.set(hx, Lk.y + 0.06, hz); siteGroup.add(hole);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.09, 4, 12), M.snow); rim.rotation.x = Math.PI / 2; rim.position.set(hx, Lk.y + 0.08, hz); siteGroup.add(rim);
      }
      S.thread(-4.5, 2.05, 1.2, 't_stillwater');
    },
    // ---------------------------------------------------------------- Harrow Farm: farmhouse, barn, hay, fences
    harrow(p) {
      const [fx, fz] = clearSpot(p, 11);
      const rot = roadBearing(fx, fz);
      const c = Math.cos(rot), s = Math.sin(rot);
      const at = (lx, lz) => [fx + lx * c + lz * s, fz - lx * s + lz * c];
      // the farmhouse: long, low, a wide porch, lit
      const [x1, z1] = at(-7, 0);
      const P = placeHouse({ seed: 77, W: 7.8, D: 5.8, WH: 2.5, RH: 1.9, interior: true, gableWindow: true,
        openings: [{ wall: 'front', type: 'door', u0: -0.5, u1: 0.5, v0: 0, v1: 2.0 }, { wall: 'front', type: 'window', u0: -3.2, u1: -2.2, v0: 0.95, v1: 1.8, lit: true, shutters: true }, { wall: 'front', type: 'window', u0: 1.6, u1: 2.6, v0: 0.95, v1: 1.8, lit: true, shutters: true }, { wall: 'left', type: 'window', u0: -0.6, u1: 0.4, v0: 0.95, v1: 1.75, lit: true, dim: true }] }, x1, z1, rot, siteGroup);
      P.h.door = { u0: -0.5, u1: 0.5, v0: 0, v1: 2.0 };
      porch(P, 5.2, true);
      const { tw } = enterable(P, 'izba', (h) => {
        // a loom, a cradle, a churn
        h.box(1.0, 1.3, 0.12, M.dark, h.W / 2 - 0.9, h.FL + 0.65, -h.D / 2 + 0.5);
        h.box(0.9, 0.06, 0.6, M.dark, h.W / 2 - 0.9, h.FL + 0.75, -h.D / 2 + 0.85);
        const cr = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.9, 10, 1, true, 0, Math.PI), M.planks); cr.rotation.z = Math.PI / 2; cr.rotation.y = Math.PI / 2; cr.position.set(h.W / 2 - 0.8, h.FL + 0.35, 0.9); h.stat.add(cr);
        h.box(0.3, 0.7, 0.3, M.planks, -0.4, h.FL + 0.35, -h.D / 2 + 0.4);
      });
      readNote('harrow', 'Read the tally', tw(new THREE.Vector3(1.2, P.h.FL + 0.95, -P.h.D / 2 + 0.55)));
      // the barn: big, closed, double doors, a hay hatch
      const [x2, z2] = at(8, -3);
      const B = placeHouse({ seed: 78, W: 9.5, D: 7.5, WH: 3.6, RH: 2.6, chimney: false, carved: false, lit: false, FL: 0.2,
        openings: [{ wall: 'front', type: 'window', u0: -0.9, u1: 0.9, v0: 3.0, v1: 3.6, lit: false }] }, x2, z2, rot, siteGroup);
      for (const sx of [-1, 1]) { B.h.box(1.6, 3.0, 0.12, M.planks, sx * 0.82, B.h.FL + 1.5, B.h.D / 2 + 0.08, 1.4); B.h.box(1.5, 0.12, 0.14, M.dark, sx * 0.82, B.h.FL + 1.5, B.h.D / 2 + 0.16); }
      B.h.box(3.4, 0.06, 1.6, M.snowShade, 0, 0.03, B.h.D / 2 + 1.0);
      closed(B);
      // haystacks, round and snow-capped; a well; fences with leaning posts
      const S = makeSite(fx, fz, rot);
      for (const [hx, hz, r] of [[3, 9, 1.6], [6.5, 10.5, 1.3], [12.5, 6, 1.5]]) {
        S.add(new THREE.CylinderGeometry(r * 0.7, r, 2.2, 10), MW.hay, hx, S.gy(hx, hz) + 1.0, hz);
        S.add(new THREE.SphereGeometry(r * 0.78, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, hx, S.gy(hx, hz) + 2.05, hz).scale.y = 0.75;
        S.cyl(0.05, 0.05, 1.2, M.log, hx, S.gy(hx, hz) + 3.0, hz);
        S.post(hx, hz, r * 0.95);
      }
      S.cyl(0.8, 0.85, 0.85, M.stone, -1, S.gy(-1, 8) + 0.4, 8, 12); S.post(-1, 8, 0.9);
      S.box(1.8, 0.1, 0.1, M.log, -1, S.gy(-1, 8) + 2.0, 8);
      for (const sx of [-0.85, 0.85]) S.box(0.12, 1.9, 0.12, M.log, -1 + sx, S.gy(-1, 8) + 1.05, 8);
      S.cyl(0.75, 0.75, 0.08, M.snow, -1, S.gy(-1, 8) + 0.86, 8, 12);
      // fence round the yard, broken in two places
      const fence = [[-14, -7], [-14, 14], [18, 14], [18, -9]];
      for (let e = 0; e < fence.length - 1; e++) {
        const [ax, az] = fence[e], [bx, bz] = fence[e + 1], len = Math.hypot(bx - ax, bz - az), n = Math.round(len / 2.4);
        for (let k = 0; k <= n; k++) {
          const t = k / n, lx = lerp(ax, bx, t), lz = lerp(az, bz, t);
          const lean = (vnoise(lx * 0.7, lz * 0.7) - 0.5) * 0.3;
          S.box(0.12, 1.25, 0.12, M.log, lx, S.gy(lx, lz) + 0.55, lz).rotation.z = lean;
          if (k < n && (e * 7 + k) % 9 !== 4) {
            const mx = lerp(ax, bx, (k + 0.5) / n), mz = lerp(az, bz, (k + 0.5) / n), ang = Math.atan2(bz - az, bx - ax);
            for (const hy of [0.45, 0.9]) S.box(2.4, 0.08, 0.06, M.log, mx, S.gy(mx, mz) + hy, mz, -ang);
            S.box(2.3, 0.06, 0.1, M.snow, mx, S.gy(mx, mz) + 0.96, mz, -ang);
            S.solid(mx, mz, 1.2, 0.08, -ang, S.gy(mx, mz) + 1.1);
          }
        }
      }
      S.thread(-14, S.gy(-14, 14) + 1.2, 14, 't_harrow');
    },
    // ---------------------------------------------------------------- the Lost Caravan
    caravan(p) {
      const S = makeSite(p.x, p.z, roadBearing(p.x, p.z) + 0.3);
      const wagon = (lx, lz, ry, tilt, cover) => {
        const w = new THREE.Group(); w.position.set(lx, S.gy(lx, lz) + 0.75, lz); w.rotation.set(0, ry, tilt); S.g.add(w);
        const b = (gw, gh, gd, mat, x, y, z) => { const m = new THREE.Mesh(boxUV(new THREE.BoxGeometry(gw, gh, gd), gw, gh, gd, 1.4), mat); m.position.set(x, y, z); m.castShadow = true; w.add(m); return m; };
        b(1.8, 0.12, 3.8, M.planks, 0, 0, 0);
        for (const sx of [-0.9, 0.9]) b(0.08, 0.55, 3.8, M.planks, sx, 0.3, 0);
        b(1.8, 0.55, 0.08, M.planks, 0, 0.3, -1.9);
        for (const [sx, sz] of [[-1, -1.3], [1, -1.3], [-1, 1.3], [1, 1.3]]) {
          const wh = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.07, 4, 12), MW.wheel); wh.position.set(sx * 1.0, -0.2, sz); wh.rotation.y = Math.PI / 2; w.add(wh);
        }
        if (cover) {
          const c = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 3.4, 10, 1, true, Math.PI / 2, Math.PI), cover); c.rotation.x = Math.PI / 2; c.position.y = 0.55; c.scale.set(1, 1, 1.1); w.add(c);
          const sn = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.02, 3.2, 10, 1, true, Math.PI - 0.7, 1.4), M.snow); sn.rotation.x = Math.PI / 2; sn.position.y = 0.58; w.add(sn);
        } else for (let k = 0; k < 4; k++) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.04, 3, 10, Math.PI), M.log); h.position.set(0, 0.55, -1.4 + k * 0.95); h.rotation.y = Math.PI / 2; w.add(h); }
        b(0.1, 0.1, 2.0, M.log, 0, -0.1, 2.8);
        S.solid(lx, lz, 1.0, 2.0, ry, 2.2);
      };
      wagon(-4, 0, 0.3, 0.04, MW.canvas);
      wagon(3.5, -3, -0.5, -0.18, null);
      wagon(1, 6, 1.4, 0.08, MW.canvasDark);
      S.firePit(0, 1, false);
      for (const [cx, cz] of [[2, 2], [2.6, 1.6], [-1.5, 3.4]]) { S.box(0.6, 0.5, 0.6, M.planks, cx, S.gy(cx, cz) + 0.22, cz, cx); S.box(0.62, 0.08, 0.62, M.snow, cx, S.gy(cx, cz) + 0.5, cz, cx); S.post(cx, cz, 0.4); }
      // the steward's crate, prised open, full of snow
      S.box(1.2, 0.8, 0.8, M.dark, -2.5, S.gy(-2.5, -3) + 0.4, -3, 0.4); S.box(1.1, 0.12, 0.7, M.snow, -2.5, S.gy(-2.5, -3) + 0.82, -3, 0.4); S.post(-2.5, -3, 0.6);
      readNote('caravan', 'Read the ledger', S.world(2, S.gy(2, 2) + 0.6, 2));
    },
    // ---------------------------------------------------------------- the Standing Stones of Ure
    stones(p) {
      const S = makeSite(p.x, p.z, 0.2, p.y);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2, r = 9 + (i % 2) * 0.6;
        const lx = Math.sin(a) * r, lz = Math.cos(a) * r;
        if (i === 6) { const st = S.box(1.2, 0.8, 3.6, MW.stoneOld, lx, S.gy(lx, lz) + 0.25, lz, a + 0.4, 0.8); st.rotation.z = 0.1; S.solid(lx, lz, 0.6, 1.8, a + 0.4, 1.0); continue; }
        const h = 2.8 + vnoise(i, 1) * 2.2;
        const st = S.box(1.1 + (i % 3) * 0.2, h, 0.7, MW.stoneOld, lx, S.gy(lx, lz) + h / 2 - 0.2, lz, a, 0.8);
        st.rotation.z = (vnoise(i, 4) - 0.5) * 0.12;
        S.box(1.0, 0.12, 0.6, M.snow, lx, S.gy(lx, lz) + h - 0.15, lz, a);
        S.solid(lx, lz, 0.65, 0.4, a);
      }
      S.box(2.6, 0.6, 1.4, MW.stone, 0, S.gy(0, 0) + 0.25, 0, 0, 0.8); S.box(2.4, 0.08, 1.2, M.snow, 0, S.gy(0, 0) + 0.58, 0); S.plat(0, 0, 1.3, 0.7, S.gy(0, 0) + 0.6);
    },
    // ---------------------------------------------------------------- Eagle Cairn
    eagle(p) {
      const S = makeSite(p.x, p.z, 0, p.y);
      for (let k = 0; k < 14; k++) { const a = k * 2.4, r = (1 - k / 14) * 1.6; rock(S, Math.cos(a) * r, Math.sin(a) * r, 0.75 - k * 0.03, 0.8, k, false).position.y += k * 0.22; }
      S.post(0, 0, 1.6);
      S.cyl(0.05, 0.06, 4.5, M.log, 0, 4.0, 0);
      const flag = S.box(1.1, 0.5, 0.02, MW.red, 0.6, 5.9, 0); flag.rotation.y = 0.3;
    },
    // ---------------------------------------------------------------- the Woodcutters' Lodge on the north road
    woodcutter(p) {
      const [hx, hz] = clearSpot(p, 10);
      const rot = roadBearing(hx, hz);
      const P = placeHouse({ seed: 91, W: 6.8, D: 5.6, WH: 2.6, RH: 1.8, interior: true,
        openings: [{ wall: 'front', type: 'door', u0: -0.5, u1: 0.5, v0: 0, v1: 2.0 }, { wall: 'front', type: 'window', u0: -2.4, u1: -1.2, v0: 0.95, v1: 1.8, lit: true, shutters: true }, { wall: 'right', type: 'window', u0: -0.4, u1: 0.6, v0: 0.95, v1: 1.75, lit: true, dim: true }] }, hx, hz, rot, siteGroup);
      P.h.door = { u0: -0.5, u1: 0.5, v0: 0, v1: 2.0 };
      porch(P, 2.4, true);
      const { tw } = enterable(P, 'izba', (h) => {
        // axes and a two-man saw on the wall
        h.box(1.6, 0.1, 0.03, M.metal, 0.3, h.FL + 1.7, -h.D / 2 + 0.14);
        for (const dx of [-0.6, -0.3]) { h.box(0.05, 0.8, 0.05, M.log, h.W / 2 - 0.14, h.FL + 1.2, dx); h.box(0.04, 0.12, 0.2, M.metal, h.W / 2 - 0.14, h.FL + 1.55, dx + 0.08); }
      });
      readNote('woodcutter', 'Read the lodge rules', tw(new THREE.Vector3(0, P.h.FL + 2.15, P.h.D / 2 + 0.1)));
      const S = makeSite(hx, hz, rot);
      // stacked logs under snow, a sawhorse, a log sledge, chopping block with an axe
      for (let row = 0; row < 3; row++) for (let i = 0; i < 6 - row; i++) {
        const lg = S.add(kit.logGeo(5.5, 0.24, 8), M.logEnd, -7, S.gy(-7, -2) + 0.25 + row * 0.44, -3.4 + i * 0.5 + row * 0.25); lg.rotation.x = Math.PI / 2; lg.rotation.z = Math.PI / 2;
      }
      S.box(1.6, 0.2, 5.6, M.snow, -7, S.gy(-7, -2) + 1.45, -2); S.solid(-7, -2, 0.9, 2.8, 0, 1.4);
      S.box(1.4, 0.12, 0.2, M.log, 5, S.gy(5, 2) + 0.8, 2); for (const sx of [-0.55, 0.55]) for (const sz of [-1, 1]) S.box(0.08, 0.9, 0.08, M.log, 5 + sx, S.gy(5, 2) + 0.4, 2 + sz * 0.15).rotation.x = sz * 0.3;
      S.box(1.2, 0.12, 3.2, M.planks, 6, S.gy(6, -4) + 0.3, -4, 0.3); for (const sx of [-0.55, 0.55]) S.box(0.08, 0.14, 3.6, M.dark, 6 + sx, S.gy(6, -4) + 0.12, -4, 0.3); S.solid(6, -4, 0.7, 1.8, 0.3, 0.6);
      S.cyl(0.32, 0.36, 0.55, M.logEnd, 3.5, S.gy(3.5, 5) + 0.25, 5, 9); S.post(3.5, 5, 0.38);
      const ax = S.box(0.05, 0.75, 0.05, M.log, 3.6, S.gy(3.5, 5) + 0.75, 5); ax.rotation.z = -0.5;
    },
    // ---------------------------------------------------------------- the Hunters' Shelter: lean-to, live fire
    shelter(p) {
      const S = makeSite(p.x, p.z, roadBearing(p.x, p.z), p.y);
      for (const sx of [-1.6, 1.6]) { S.cyl(0.09, 0.11, 2.4, M.log, sx, 1.1, 0.6); S.post(sx, 0.6, 0.12); }
      const roof = S.box(3.8, 0.1, 2.8, M.log, 0, 1.4, -0.4); roof.rotation.x = 0.62;
      const rs = S.box(3.7, 0.18, 2.6, M.snow, 0, 1.52, -0.5); rs.rotation.x = 0.62;
      S.solid(0, -1.5, 1.9, 0.2, 0, 1.0);
      S.box(3.2, 0.14, 1.4, MW.canvasDark, 0, 0.1, -0.6);
      for (let k = 0; k < 2; k++) { const hd = S.box(1.0, 0.7, 0.03, M.leather, -3 + k * 1.2, 1.2, 0.8); hd.rotation.z = 0.05 * k; }
      for (const sx of [-3.6, -1.4]) S.cyl(0.04, 0.05, 1.7, M.log, sx, 0.8, 0.8);
      S.box(2.4, 0.05, 0.05, M.log, -2.5, 1.62, 0.8);
      S.firePit(0, 2.3, true);
      S.thread(1.6, 2.1, 0.6, 't_shelter');
    },
    // ---------------------------------------------------------------- the survey's fourth camp, long dead
    deadcamp(p) {
      const S = makeSite(p.x, p.z, 0.9, p.y);
      const tent = (lx, lz, ry, fallen) => {
        const t = S.add(new THREE.ConeGeometry(1.8, 2.2, 4, 1, true), MW.canvas, lx, S.gy(lx, lz) + (fallen ? 0.5 : 1.05), lz, ry + Math.PI / 4);
        t.scale.set(1, fallen ? 0.45 : 1, 1.4); if (fallen) t.rotation.z = 0.3;
        S.add(new THREE.SphereGeometry(1.3, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, lx, S.gy(lx, lz) - 0.1, lz).scale.set(1.2, 0.4, 1.4);
        S.solid(lx, lz, 1.2, 1.4, ry, 1.6);
      };
      tent(-4, 1, 0.2, false); tent(3.5, -2, -0.4, true); tent(1, 4.5, 0.8, true);
      S.firePit(0, 0, false);
      S.cyl(0.05, 0.06, 3.4, M.log, -1.5, 1.7, -3.2); S.post(-1.5, -3.2, 0.08);
      const ban = S.box(0.8, 1.1, 0.02, MW.canvasDark, -1.1, 2.7, -3.2); ban.rotation.y = 0.2;
      // the cartographer's chest; snow mounds that might be anything
      S.box(0.9, 0.5, 0.55, M.dark, 1.4, S.gy(1.4, -0.6) + 0.25, -0.6, 0.5); S.box(0.92, 0.06, 0.58, M.snow, 1.4, S.gy(1.4, -0.6) + 0.52, -0.6, 0.5); S.post(1.4, -0.6, 0.5);
      readNote('deadcamp', 'Open the chest', S.world(1.4, S.gy(1.4, -0.6) + 0.6, -0.6));
      for (const [mx, mz] of [[-2, -1], [4, 2], [-5, -3]]) S.add(new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, mx, S.gy(mx, mz) - 0.1, mz).scale.set(0.5, 0.35, 1.0);
      S.thread(-1.5, 2.2, -3.2, 't_deadcamp');
    },
    // ---------------------------------------------------------------- the Grey Hand: five fingers of stone
    hand(p) {
      const S = makeSite(p.x, p.z, 0.4, p.y);
      const F = [[-5, 1, 7, -0.25], [-2.4, -2.2, 10, -0.1], [0.4, -3, 11.5, 0], [3.2, -2.2, 9.5, 0.1], [6, 2.4, 5.5, 0.45]];
      F.forEach(([lx, lz, h, lean], i) => { const m = rock(S, lx, lz, 1.5, 1, i + 2, false); m.scale.set(1.25, h / 0.75, 1.15); m.position.y = S.gy(lx, lz) - 0.8; m.rotation.z = lean; S.post(lx, lz, 1.2); });
      rock(S, 0, 2, 3.0, 0.5, 5);
      S.thread(0.4, 1.4, -1.6, 't_hand');
    },
    // ---------------------------------------------------------------- Wolfden Cave
    cave(p) {
      const S = makeSite(p.x, p.z, faceTo(p.x, p.z, ROADS.north.at(710)[0], ROADS.north.at(710)[1]), p.y);
      // the mouth: a heap of great boulders round a dark gap, a short tunnel behind
      // two tall flanks hold up a lintel stone; the hill's bulk is heaped behind
      const big = [[-3.0, -2.4, 2.8, 3.4], [3.0, -2.6, 2.8, 3.2], [-5.8, -4.5, 3.6, 2.6], [5.8, -5, 3.6, 2.4], [-2.8, -7.5, 4.6, 2.4], [2.8, -8, 4.6, 2.5], [0, -10, 5.5, 2.2], [-7.5, -8.5, 3.4, 1.4], [7.5, -9, 3.4, 1.3]];
      big.forEach(([lx, lz, sc, sy], i) => rock(S, lx, lz, sc, sy, i));
      const g0 = S.gy(0, -2.6);
      const roofR = rock(S, 0, -3.0, 3.4, 0.5, 4, false); roofR.position.y = g0 + 3.4; roofR.scale.set(5.2, 1.5, 3.4);
      // the throat: a black tunnel running into the hill behind the mouth
      S.box(2.8, 3.2, 4.5, M.black, 0, g0 + 1.4, -5.0);
      const mouth = S.add(new THREE.PlaneGeometry(2.8, 3.1), M.black, 0, g0 + 1.45, -2.75); mouth.castShadow = false;
      S.add(new THREE.SphereGeometry(1, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, 0, g0 - 0.15, -1.6).scale.set(1.6, 0.35, 1.0);
      for (let k = 0; k < 6; k++) S.add(new THREE.CylinderGeometry(0.03, 0.05, 0.5 + (k % 3) * 0.2, 4), MW.bone, -1 + k * 0.45, S.gy(0, 0) + 0.05, 0.5 + (k % 2) * 0.6, k, Math.PI / 2, 0);
      S.add(new THREE.SphereGeometry(0.16, 8, 6), MW.bone, 1.2, S.gy(1.2, 1.4) + 0.1, 1.4);
      S.solid(0, -3.6, 1.8, 0.5);
    },
    // ---------------------------------------------------------------- Odran's Gate across the pass
    gate(p) {
      const q = { d: 0, s: 0 }; ROADS.north.dist(p.x, p.z, q);
      const [ax, az] = ROADS.north.at(q.s - 6), [bx, bz] = ROADS.north.at(q.s + 6);
      const rot = Math.atan2(bx - ax, bz - az) + Math.PI; // local +z points back down the road
      const S = makeSite(p.x, p.z, rot, p.y);
      // the wall climbs the valley sides until it meets the rock
      for (const side of [-1, 1]) {
        for (let k = 0; k < 14; k++) {
          const lx = side * (4.4 + k * 3.4), g0 = S.gy(lx, 0), h = 9 - Math.min(5, k * 0.25);
          S.box(3.5, h + 4, 3.0, MW.stoneDark, lx, g0 + h / 2 - 2, 0, 0, 0.7);
          S.box(3.5, 0.3, 3.0, M.snow, lx, g0 + h + 0.1, 0);
          if (k % 2 === 0) S.box(0.9, 0.9, 3.0, MW.stoneDark, lx, g0 + h + 0.45, 0, 0, 0.7);
          S.solid(lx, 0, 1.75, 1.5);
        }
      }
      // twin towers and the great gate, shut fast, iron bands white with frost
      for (const sx of [-1, 1]) {
        S.box(4.6, 15, 4.6, MW.stoneDark, sx * 5.4, S.gy(sx * 5.4, 0) + 6.5, 0, 0, 0.6);
        S.box(5.2, 0.6, 5.2, MW.stone, sx * 5.4, S.gy(sx * 5.4, 0) + 14.2, 0, 0, 0.6);
        for (let k = 0; k < 4; k++) S.box(1.0, 1.1, 1.0, MW.stoneDark, sx * 5.4 + (k < 2 ? -1.8 : 1.8), S.gy(sx * 5.4, 0) + 15, k % 2 ? -1.8 : 1.8);
        S.box(0.4, 1.0, 0.1, M.black, sx * 5.4, S.gy(sx * 5.4, 0) + 9, 2.32);
        S.solid(sx * 5.4, 0, 2.3, 2.3);
      }
      const gy0 = S.gy(0, 0);
      S.box(6.4, 8.0, 0.6, M.dark, 0, gy0 + 4, 0.4, 0, 0.9);
      for (const hy of [1.2, 3.4, 5.6, 7.4]) S.box(6.3, 0.22, 0.12, M.metal, 0, gy0 + hy, 0.75);
      S.box(6.6, 1.2, 1.4, MW.stoneDark, 0, gy0 + 8.6, 0.2, 0, 0.7);
      S.box(6.6, 0.3, 1.4, M.snow, 0, gy0 + 9.35, 0.2);
      S.solid(0, 0.3, 3.3, 0.6);
      S.add(new THREE.SphereGeometry(1, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, 0, gy0 - 0.2, 1.5).scale.set(3.4, 0.9, 1.4);
      readNote('gate', 'Read the lintel', S.world(0, gy0 + 1.6, 1.6));
      S.thread(-3.4, gy0 + 1.8, 2.4, 't_gate');
    },
    // ---------------------------------------------------------------- the Hag's Rest, deep in the Wilds
    witch(p) {
      const [hx, hz] = clearSpot(p, 8);
      const rot = roadBearing(hx, hz) + 0.25;
      const P = placeHouse({ seed: 13, W: 6.2, D: 5.4, WH: 2.2, RH: 2.3, interior: true, carved: false,
        openings: [{ wall: 'front', type: 'door', u0: -0.5, u1: 0.45, v0: 0, v1: 1.85 }, { wall: 'front', type: 'window', u0: 1.3, u1: 1.9, v0: 1.05, v1: 1.6, lit: true, dim: true }, { wall: 'left', type: 'window', u0: 0.2, u1: 0.7, v0: 1.1, v1: 1.5, lit: true, dim: true }] }, hx, hz, rot, siteGroup);
      P.h.door = { u0: -0.5, u1: 0.45, v0: 0, v1: 1.85 };
      kit.addSteps(P.h, P.spot, P.y, -0.02, P.h.D / 2 + 0.25, 1.1, 2);
      // the hut sags: a crooked roof ridge of bones and antlers
      for (let k = 0; k < 5; k++) { const an = P.h.add(new THREE.CylinderGeometry(0.02, 0.05, 0.9, 4), MW.bone, -2 + k, P.h.WT + P.h.RH + 0.3, 0); an.rotation.z = (k % 2 ? 0.6 : -0.6); }
      const { tw } = enterable(P, 'izba', (h) => {
        // bundles of herbs from the beams, a black pot on the stove, skulls on the shelf
        for (let k = 0; k < 8; k++) h.box(0.12, 0.35, 0.12, M.herbs, -1.6 + k * 0.42, h.WT - 0.1, 1.4);
        const pot = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 7), M.black); pot.position.set(-h.W / 2 + 1.5, h.FL + 1.85, -h.D / 2 + 0.95); h.stat.add(pot);
        for (let k = 0; k < 3; k++) { const sk = new THREE.Mesh(new THREE.SphereGeometry(0.11, 7, 5), MW.bone); sk.position.set(h.W / 2 - 0.25, h.FL + 1.55, -1 + k * 0.35); h.stat.add(sk); }
        h.box(0.2, 0.04, 1.2, M.planks, h.W / 2 - 0.22, h.FL + 1.43, -0.65);
      });
      readNote('witch', 'Read what she left', tw(new THREE.Vector3(1.6, P.h.FL + 0.95, -P.h.D / 2 + 0.55)));
      const S = makeSite(hx, hz, rot);
      // charms hung in the trees around: sticks bound in crosses, bone and red wool
      for (let k = 0; k < 9; k++) {
        const a = k * 0.7 + 0.4, r = 7 + (k % 3) * 2.5, lx = Math.sin(a) * r, lz = Math.cos(a) * r;
        S.cyl(0.06, 0.08, 2.4, M.log, lx, S.gy(lx, lz) + 1.1, lz); S.post(lx, lz, 0.1);
        S.box(0.9, 0.05, 0.05, M.log, lx, S.gy(lx, lz) + 2.0, lz, a); S.box(0.05, 0.9, 0.05, M.log, lx, S.gy(lx, lz) + 2.0, lz, a);
        S.add(new THREE.SphereGeometry(0.1, 6, 5), MW.bone, lx, S.gy(lx, lz) + 1.5, lz);
        S.box(0.04, 0.5, 0.02, MW.red, lx + 0.1, S.gy(lx, lz) + 1.65, lz, a);
      }
      S.firePit(-3.5, 4, true);
    },
    // ---------------------------------------------------------------- the Ring of Thorns
    circle(p) {
      const S = makeSite(p.x, p.z, 0, p.y);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2, lx = Math.sin(a) * 9, lz = Math.cos(a) * 9;
        S.cyl(0.08, 0.12, 2.8, M.log, lx, S.gy(lx, lz) + 1.2, lz); S.post(lx, lz, 0.14);
        const sk = S.add(new THREE.SphereGeometry(0.2, 8, 6), MW.bone, lx, S.gy(lx, lz) + 2.75, lz); sk.scale.set(0.9, 1, 1.15);
        for (const s2 of [-1, 1]) { const an = S.add(new THREE.CylinderGeometry(0.02, 0.05, 0.8, 4), MW.bone, lx + s2 * 0.25, S.gy(lx, lz) + 3.0, lz); an.rotation.z = s2 * 0.7; }
        S.box(0.05, 0.7, 0.02, MW.red, lx, S.gy(lx, lz) + 2.1, lz + 0.12);
      }
      for (let k = 0; k < 26; k++) { const a = (k / 26) * Math.PI * 2, r = 12 + (k % 3) * 0.6; deadTrunk(S, Math.sin(a) * r, Math.cos(a) * r, 1.4 + (k % 4) * 0.4, 0.06, 300 + k); }
      S.box(2.0, 0.35, 2.0, MW.stoneDark, 0, S.gy(0, 0) + 0.12, 0, 0.3, 0.8);
      S.thread(0, S.gy(0, 0) + 0.5, 0.3, 't_circle');
    },
    // ---------------------------------------------------------------- the Antler Shrine
    shrine(p) {
      const S = makeSite(p.x, p.z, roadBearing(p.x, p.z), p.y);
      S.cyl(0.14, 0.18, 1.6, M.log, 0, 0.7, 0); S.post(0, 0, 0.2);
      S.box(1.0, 0.9, 0.7, M.dark, 0, 1.9, 0);
      S.box(0.6, 0.5, 0.05, M.black, 0, 1.9, 0.33);
      for (const sx of [-1, 1]) { const r = S.box(0.75, 0.06, 1.0, M.roof, sx * 0.32, 2.5, 0); r.rotation.z = -sx * 0.6; }
      for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) { const an = S.add(new THREE.CylinderGeometry(0.015, 0.04, 0.6 - k * 0.12, 4), MW.bone, sx * (0.2 + k * 0.18), 2.85 + k * 0.12, 0); an.rotation.z = -sx * (0.5 + k * 0.25); }
      for (let k = 0; k < 5; k++) { S.cyl(0.03, 0.03, 0.14, M.candle, -0.3 + k * 0.15, S.gy(0, 0.8) + 0.07, 0.8); }
      S.box(1.6, 0.25, 0.6, MW.stone, 0, S.gy(0, 0.8) - 0.05, 0.8);
    },
    // ---------------------------------------------------------------- the Watching Trees
    carved(p) {
      const S = makeSite(p.x, p.z, 0.3, p.y);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3, r = 7, lx = Math.sin(a) * r, lz = Math.cos(a) * r;
        deadTrunk(S, lx, lz, 7 + (k % 3) * 2, 0.45, 500 + k);
        const face = faceTo(lx, lz, 0, 0), fy = S.gy(lx, lz) + 2.1, fx = lx + Math.sin(face) * 0.42, fz = lz + Math.cos(face) * 0.42;
        for (const sx of [-0.13, 0.13]) S.box(0.1, 0.07, 0.06, M.black, fx + Math.cos(face) * sx, fy, fz - Math.sin(face) * sx, face);
        S.box(0.2, 0.06, 0.06, M.black, fx, fy - 0.35, fz, face);
      }
    },
    // ---------------------------------------------------------------- the Wreck of the Merrow, on the shore of Long Lake
    boat(p) {
      const S = makeSite(p.x, p.z, faceTo(p.x, p.z, LAYOUT.lake.x, LAYOUT.lake.z) + 1.2);
      const hull = S.add(new THREE.CylinderGeometry(1.5, 1.5, 7, 12, 1, true, -Math.PI / 2, Math.PI), M.planks, 0, S.gy(0, 0) + 0.35, 0, 0, Math.PI / 2, 0.22);
      hull.scale.set(1, 1, 0.65); hull.material.side = THREE.FrontSide;
      for (let k = 0; k < 6; k++) { const rib = S.add(new THREE.TorusGeometry(1.45, 0.06, 3, 8, Math.PI), M.dark, 0, S.gy(0, 0) + 0.35, -3 + k * 1.2, 0, 0, Math.PI + 0.22); rib.scale.y = 0.65; }
      const mast = S.cyl(0.1, 0.13, 4, M.log, 0.3, S.gy(0, 0) + 1.6, 0.6); mast.rotation.z = 0.7;
      S.add(new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, 0.4, S.gy(0, 0) - 0.1, 0).scale.set(1.6, 0.5, 3.0);
      S.solid(0, 0, 1.4, 3.5, 0, 2.0);
    },
    // ---------------------------------------------------------------- Fort Caern, on its hill above the south road
    fort(p) {
      const S = makeSite(p.x, p.z, roadBearing(p.x, p.z), p.y);
      const H = 5.5, half = 20;
      const wall = (ax, az, bx, bz, gaps) => {
        const len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bz - az, bx - ax), n = Math.ceil(len / 4);
        for (let k = 0; k < n; k++) {
          if (gaps.includes(k)) continue;
          const t = (k + 0.5) / n, lx = lerp(ax, bx, t), lz = lerp(az, bz, t);
          const h = H * (0.45 + 0.55 * vnoise(lx * 0.2, lz * 0.2)), g0 = S.gy(lx, lz);
          S.box(len / n + 0.05, h + 2, 1.6, MW.stoneOld, lx, g0 + h / 2 - 1, lz, -ang, 0.7);
          S.box(len / n, 0.25, 1.6, M.snow, lx, g0 + h + 0.05, lz, -ang);
          S.solid(lx, lz, len / n / 2, 0.8, -ang);
        }
      };
      wall(-half, half, half, half, [4, 5]); // the gate side, toward the road
      wall(half, half, half, -half, [7]);
      wall(half, -half, -half, -half, [2, 3, 8]);
      wall(-half, -half, -half, half, [5, 6]);
      for (const [cx, cz] of [[-half, -half], [half, -half], [half, half], [-half, half]]) {
        const h = 7 + vnoise(cx, cz) * 3;
        S.cyl(3.0, 3.3, h, MW.stoneOld, cx, S.gy(cx, cz) + h / 2 - 0.5, cz, 10); S.post(cx, cz, 3.2);
        S.cyl(3.0, 3.0, 0.3, M.snow, cx, S.gy(cx, cz) + h - 0.3, cz, 10);
      }
      // the keep: a shell with one wall gone
      for (const [lx, lz, w, d] of [[-4, -8, 10, 1.4], [1, -3, 1.4, 10], [-9, -3, 1.4, 10]]) {
        const g0 = S.gy(lx, lz); S.box(w, 9, d, MW.stoneDark, lx, g0 + 3.5, lz, 0, 0.7); S.box(w, 0.3, d, M.snow, lx, g0 + 8.1, lz); S.solid(lx, lz, w / 2, d / 2);
      }
      for (let i = 0; i < 14; i++) rock(S, Math.sin(i * 2.3) * 14, Math.cos(i * 1.9) * 13, 0.5 + (i % 4) * 0.3, 0.6, i);
    },
    // ---------------------------------------------------------------- the Broken Bridge
    bridge(p) {
      const q = { d: 0, s: 0 }; ROADS.south.dist(p.x, p.z, q);
      const [ax, az] = ROADS.south.at(q.s - 5), [bx, bz] = ROADS.south.at(q.s + 5);
      const rot = Math.atan2(bx - ax, bz - az); // local +z along the road
      const S = makeSite(p.x + Math.cos(rot) * 9, p.z - Math.sin(rot) * 9, rot, p.y);
      const riv = riverAt(p.x, p.z), wy = riv ? riv.y - S.y : -2;
      const deckY = Math.max(S.gy(0, -12), S.gy(0, 12)) + 0.4;
      for (const sz of [-1, 1]) {
        const lz = sz * 9.5, g0 = S.gy(0, lz);
        S.box(4.2, deckY - g0 + 2, 3.2, MW.stoneOld, 0, (deckY + g0) / 2 - 1, lz, 0, 0.7); S.solid(0, lz, 2.1, 1.6, 0, deckY + 0.05);
        S.box(3.6, 0.3, 5.5, MW.stone, 0, deckY, sz * 5.6, 0, 0.8);
        S.plat(0, sz * 5.6, 1.8, 2.75, deckY + 0.15);
        S.plat(0, lz, 2.1, 1.6, deckY + 0.15);
        for (const sx of [-1.7, 1.7]) S.box(0.3, 0.6, 5.4, MW.stoneOld, sx, deckY + 0.45, sz * 5.6, 0, 0.8);
      }
      // the middle span lies broken on the ice
      S.box(3.4, 0.4, 2.6, MW.stone, 0.4, wy + 0.25, 0.6, 0.3, 0.8).rotation.x = 0.4;
      S.box(1.6, deckY - wy, 1.6, MW.stoneOld, 0, (deckY + wy) / 2 - 0.4, -0.5, 0, 0.7); S.solid(0, -0.5, 0.8, 0.8);
      for (let k = 0; k < 6; k++) rock(S, (k - 2.5) * 1.1, 1.5 + (k % 2), 0.35 + (k % 3) * 0.15, 0.7, k, false).position.y = wy + 0.1;
    },
    // ---------------------------------------------------------------- the Barrow of Kings
    crypt(p) {
      const S = makeSite(p.x, p.z, roadBearing(p.x, p.z), p.y);
      // the mound over the chamber, a stone door frame, a step down
      S.add(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, 0, S.gy(0, -6) - 0.6, -6).scale.set(9, 5, 9);
      const fy = S.gy(0, 2.5);
      for (const sx of [-1.6, 1.6]) { S.box(0.9, 3.6, 0.9, MW.stoneOld, sx, fy + 1.6, 2.5, 0, 0.8); S.solid(sx, 2.5, 0.45, 0.45); }
      S.box(4.2, 0.9, 1.1, MW.stoneOld, 0, fy + 3.6, 2.5, 0, 0.8);
      S.box(3.6, 0.25, 1.0, M.snow, 0, fy + 4.15, 2.5);
      // the chamber: four walls under the mound, the old king's tomb at the back
      const fl = fy - 0.2, CW = 6.4, CD = 8;
      S.box(CW, 0.2, CD, MW.stoneDark, 0, fl - 0.1, 2.5 - CD / 2 - 0.5, 0, 0.8);
      S.plat(0, 2.5 - CD / 2 - 0.5, CW / 2, CD / 2, fl);
      for (const sx of [-1, 1]) { S.box(0.6, 3.4, CD, MW.stoneDark, sx * CW / 2, fl + 1.6, 2.5 - CD / 2 - 0.5, 0, 0.8); S.solid(sx * CW / 2, 2.5 - CD / 2 - 0.5, 0.3, CD / 2); }
      S.box(CW, 3.4, 0.6, MW.stoneDark, 0, fl + 1.6, 2.5 - CD - 0.5, 0, 0.8); S.solid(0, 2.5 - CD - 0.5, CW / 2, 0.3);
      S.box(CW + 0.6, 0.5, CD + 0.6, MW.stoneDark, 0, fl + 3.4, 2.5 - CD / 2 - 0.5, 0, 0.8);
      for (const sx of [-1.4, 1.4]) { S.box(1.0, 0.8, 2.2, MW.stoneOld, sx, fl + 0.4, -1.2, 0, 0.9); S.solid(sx, -1.2, 0.5, 1.1, 0, fl + 0.8); }
      S.box(1.4, 1.0, 2.6, MW.stoneOld, 0, fl + 0.5, -4.2, 0, 0.9); S.solid(0, -4.2, 0.7, 1.3);
      for (let k = 0; k < 5; k++) S.box(0.12, 0.05, 0.02, MW.rune, -0.5 + k * 0.25, fl + 1.02, -2.88);
      S.halo(0, fl + 1.4, -3.4, 2.2, '#9fd8ff', 0.35, false);
      readNote('crypt', 'Read the tomb', S.world(0, fl + 1.1, -2.7));
    },
    // ---------------------------------------------------------------- the Pale Stone
    obelisk(p) {
      const S = makeSite(p.x, p.z, 0.5, p.y);
      const ob = S.add(new THREE.CylinderGeometry(0.45, 1.0, 9, 4), MW.stoneOld, 0, 5, 0, Math.PI / 4); void ob;
      S.add(new THREE.ConeGeometry(0.45, 0.9, 4), MW.stoneOld, 0, 9.95, 0, Math.PI / 4);
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; S.box(0.6, 2.6, 0.03, MW.rune, Math.sin(a) * 0.78, 3.6, Math.cos(a) * 0.78, a); }
      S.halo(0, 3.6, 0, 4.5, '#9fd8ff', 0.3, false);
      for (const [w, h] of [[3.2, 0.35], [2.4, 0.7]]) S.box(w, h, w, MW.stone, 0, h / 2 - 0.1, 0, 0, 0.8);
      S.plat(0, 0, 1.6, 1.6, 0.25); S.plat(0, 0, 1.2, 1.2, 0.6); S.post(0, 0, 0.95);
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; rock(S, Math.sin(a) * 6, Math.cos(a) * 6, 0.45, 1.2, k); }
      S.thread(0.8, 1.2, 1.2, 't_obelisk');
    },
  };

  let siteGroup = group; // the group the house builders put into (set per place)
  const places = PLACES.map((p) => ({ p, built: false, group: null, found: store.found.includes(p.id) }));
  // places are shown out to the draw distance, where the haze has already swallowed them,
  // and built a little beyond it, so nothing ever appears in view
  const DRAW_R = quality.drawR || 560;
  const BUILD_R = DRAW_R + 40, SHOW_R = DRAW_R;
  function buildPlace(P) {
    P.built = true;
    P.group = new THREE.Group();
    group.add(P.group);
    siteGroup = P.group;
    const g0 = group.children.length;
    const before = new Set(group.children);
    try { BUILD[P.p.id]?.(P.p); }
    catch (e) { console.error('world: could not build', P.p.id, e); }
    // makeSite() puts its frames straight into the world group: gather them under the place
    for (const o of group.children.slice(g0)) if (!before.has(o) && o !== P.group) P.group.add(o);
    // bake the free-standing meshes of each site per material (vertex-coloured rocks keep their own)
    for (const o of P.group.children.slice()) {
      if (!o.isGroup || o.userData.house) continue;
      const keep = o.children.filter((c) => c.isMesh && (c.geometry.attributes.color || c.userData.live));
      for (const c of keep) o.remove(c);
      if (o.children.length) kit.bakeStatic(o);
      for (const c of keep) o.add(c);
    }
    siteGroup = group;
  }

  // ============================================================== ground clutter, sector by sector
  const SECT = 96, VIEW = quality.lite ? 190 : 250;
  const clutter = new Map();
  const protoRock = rockGeos, CAP = { rock: quality.lite ? 1200 : 2100, log: 340, stump: 460, grass: quality.lite ? 3400 : 6800, shrub: quality.lite ? 900 : 1800 };
  // fallen trunks and stumps as instanced prototypes (bark / snow / earth in one geometry, by groups)
  const barkTube = (r0, r1, len, seg, seed) => {
    const g = new THREE.CylinderGeometry(r0, r1, len, seg, Math.max(2, Math.round(len * 2)), true);
    const pp = g.attributes.position;
    for (let k = 0; k < pp.count; k++) { const x = pp.getX(k), y = pp.getY(k), z = pp.getZ(k), a = Math.atan2(z, x); const f = 1 + (vnoise(a * 2.5 + seed, y * 1.8) - 0.5) * 0.16; pp.setXYZ(k, x * f, y, z * f); }
    g.computeVertexNormals();
    return g;
  };
  const stripColor = (g) => { const n = g.index ? g.toNonIndexed() : g; if (n.attributes.color) n.deleteAttribute('color'); return n; };
  const logProto = (len, r, seed, plate) => {
    const bark = [], snow = [], earth = [];
    const t = barkTube(r * 0.55, r, len, 10, seed); t.rotateZ(-Math.PI / 2); bark.push(t);
    const top = new THREE.ConeGeometry(r * 0.55, 0.6, 7); top.rotateZ(-Math.PI / 2); top.translate(len / 2 + 0.28, 0, 0); bark.push(top);
    const rng = mulberry32(seed);
    for (let k = 0; k < 5; k++) { const l = 0.3 + rng() * 0.9, a = rng() * 6.28, b = new THREE.CylinderGeometry(0.012, r * 0.2, l, 4); b.translate(0, l / 2, 0); b.rotateX(a); b.translate((rng() - 0.3) * len * 0.8, 0, 0); bark.push(b); }
    const ridge = new THREE.CylinderGeometry(r * 0.5, r * 0.82, len * 0.9, 10); ridge.rotateZ(-Math.PI / 2); ridge.scale(1, 0.42, 1); ridge.translate(0, r * 0.62, 0); snow.push(ridge);
    if (plate) {
      const R = r * 3.4, pl = new THREE.CylinderGeometry(R, R * 0.85, 0.4, 14, 1); pl.rotateZ(Math.PI / 2); pl.scale(1, 1, 0.8); pl.translate(-len / 2 - 0.15, R * 0.35, 0); earth.push(pl);
      const sn = new THREE.SphereGeometry(R * 0.5, 10, 6); sn.scale(0.5, 0.25, 1.4); sn.translate(-len / 2 - 0.12, R, 0); snow.push(sn);
    }
    const parts = [mergeGeometries(bark.map(stripColor)), mergeGeometries(snow.map(stripColor))];
    if (earth.length) parts.push(mergeGeometries(earth.map(stripColor)));
    const g = mergeGeometries(parts, true);
    g.userData = { len, r, plate };
    return g;
  };
  const stumpProto = (r, h, seed, cut) => {
    const bark = [], top = [];
    const t = barkTube(r, r * 1.2, h, 12, seed); t.translate(0, h / 2, 0); bark.push(t);
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2, root = new THREE.CylinderGeometry(r * 0.12, r * 0.35, 0.9, 5); root.translate(0, 0.45, 0); root.rotateZ(-(Math.PI / 2 + 0.35)); root.rotateY(-a); root.translate(Math.cos(a) * r * 0.9, 0.12, Math.sin(a) * r * 0.9); bark.push(root); }
    const cap = new THREE.SphereGeometry(r * (cut ? 1.02 : 0.75), 12, 5, 0, Math.PI * 2, 0, Math.PI / 2); cap.scale(1, cut ? 0.38 : 0.3, 1); cap.translate(0, h, 0); top.push(cap);
    return mergeGeometries([mergeGeometries(bark.map(stripColor)), mergeGeometries(top.map(stripColor))], true);
  };
  const barkM = new THREE.MeshLambertMaterial({ map: T.bark });
  const earthM = new THREE.MeshLambertMaterial({ color: '#4a3c34', map: T.bark });
  const snowM = kit.M.snow;
  const logGeos = [logProto(7, 0.28, 3, true), logProto(10, 0.36, 7, false), logProto(5, 0.22, 11, true)];
  const stumpGeos = [stumpProto(0.3, 0.45, 5, true), stumpProto(0.4, 0.8, 9, false)];
  const grassMat = addWind(new THREE.MeshLambertMaterial({ map: T.grass, alphaTest: 0.5, side: THREE.DoubleSide }), { amp: 0.11, heightScale: 1 / 0.6 });
  const shrubMat = addWind(new THREE.MeshLambertMaterial({ map: T.shrub, alphaTest: 0.5, side: THREE.DoubleSide }), { amp: 0.05, heightScale: 1 / 0.85 });
  const grassGeo = crossQuad(1, 1, 3), shrubGeo = crossQuad(1, 1, 2);
  // clutter fades out with a dither over the last stretch of its range instead of blinking off
  const RANGE = { rock: VIEW, log: VIEW * 0.8, stump: VIEW * 0.6, grass: quality.lite ? 70 : 110, shrub: VIEW * 0.55 };
  const rockC = addLodFade(rockMat.clone()), barkC = addLodFade(barkM), earthC = addLodFade(earthM), snowC = addLodFade(snowM.clone());
  addLodFade(grassMat); addLodFade(shrubMat);
  const inst = (g, mat, cap, t) => {
    const geo = g.clone(), f = new Float32Array(cap * 4), R = RANGE[t];
    for (let i = 0; i < cap; i++) { f[i * 4] = -1; f[i * 4 + 1] = R; f[i * 4 + 2] = 0; f[i * 4 + 3] = R * 0.18; }
    geo.setAttribute('aFade', new THREE.InstancedBufferAttribute(f, 4));
    return { im: new THREE.InstancedMesh(geo, mat, cap), n: 0 };
  };
  const kinds = {
    rock: protoRock.map((g) => inst(g, rockC, CAP.rock, 'rock')),
    log: logGeos.map((g, i) => inst(g, i === 1 ? [barkC, snowC] : [barkC, snowC, earthC], Math.ceil(CAP.log / 3), 'log')),
    stump: stumpGeos.map((g) => inst(g, [barkC, snowC], Math.ceil(CAP.stump / 2), 'stump')),
    grass: [inst(grassGeo, grassMat, CAP.grass, 'grass')],
    shrub: [inst(shrubGeo, shrubMat, CAP.shrub, 'shrub')],
  };
  for (const list of Object.values(kinds)) for (const k of list) {
    k.im.count = 0; k.im.frustumCulled = false; k.im.castShadow = list !== kinds.grass && list !== kinds.shrub && quality.shadows; k.im.receiveShadow = true;
    group.add(k.im);
  }
  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), pp = new THREE.Vector3(), ss = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), nn = new THREE.Vector3();
  const cx = LAYOUT.center.x, cz = LAYOUT.center.z;
  function growClutter(si, sj) {
    const key = si + ',' + sj;
    if (clutter.has(key)) return;
    const rs = mulberry32(((si * 92821) ^ (sj * 68917) ^ 0x2f6b1d) >>> 0);
    const items = [];
    const x0 = si * SECT, z0 = sj * SECT;
    const ok = (x, z, pad) => x > WORLD.x0 + 6 && x < WORLD.x1 - 6 && z > WORLD.z0 + 6 && z < WORLD.z1 - 6 && Math.hypot(x - cx, z - cz) > HOME_R - 12 && !keepClear(x, z, pad);
    const sample = () => [x0 + rs() * SECT, z0 + rs() * SECT];
    const mid = [x0 + SECT / 2, z0 + SECT / 2];
    const mm = mountainMask(...mid), pm = plainsMask(...mid), wm = wildsMask(...mid), rm = ruinsMask(...mid), fd = forestDensity(...mid);
    // boulders: everywhere, thickest and biggest in the mountains
    const nRock = Math.round(8 + mm * 40 + wm * 10 + rm * 10 + fd * 6 - pm * 4);
    for (let k = 0; k < nRock; k++) {
      const [x, z] = sample(); if (!ok(x, z, 0.8)) continue;
      const big = mountainMask(x, z);
      const sc = (0.3 + Math.pow(rs(), 2.2) * (1.6 + big * 2.8)) * (rs() < 0.06 ? 1.8 : 1);
      items.push({ t: 'rock', v: Math.floor(rs() * 6), x, z, sc, rot: rs() * 6.28 });
      if (sc > 0.55) physics.addCircle(x, z, sc * 0.85);
    }
    // fallen trees and stumps where the forest is
    const nLog = Math.round(fd * 5 + wm * 4);
    for (let k = 0; k < nLog; k++) {
      const [x, z] = sample(); if (!ok(x, z, 4)) continue;
      const v = Math.floor(rs() * 3), len = logGeos[v].userData.len, rot = rs() * 6.28, dx = Math.cos(rot), dz = -Math.sin(rot);
      const y0 = terrainHeight(x - dx * len / 2, z - dz * len / 2), y1 = terrainHeight(x + dx * len / 2, z + dz * len / 2);
      if (Math.abs(y1 - y0) > len * 0.35) continue;
      items.push({ t: 'log', v, x, z, rot, tilt: Math.atan2(y1 - y0, len), y: (y0 + y1) / 2 + logGeos[v].userData.r * 0.6 });
      const lr = logGeos[v].userData.r, cy = (y0 + y1) / 2 + lr * 0.6;
      physics.addLog(x - dx * len / 2, cy - (y1 - y0) / 2, z - dz * len / 2, x + dx * len / 2, cy + (y1 - y0) / 2, z + dz * len / 2, lr * 0.85 + 0.06);
      if (logGeos[v].userData.plate) { const R = lr * 3.4; physics.addBox(x - dx * (len / 2 + 0.15), z - dz * (len / 2 + 0.15), 0.25, R * 0.8, rot, cy - R, cy + R * 1.35); }
    }
    const nStump = Math.round(fd * 6 + wm * 3);
    for (let k = 0; k < nStump; k++) {
      const [x, z] = sample(); if (!ok(x, z, 1.5)) continue;
      const v = Math.floor(rs() * 2);
      items.push({ t: 'stump', v, x, z, rot: rs() * 6.28, sc: 0.8 + rs() * 0.5 });
      physics.addCircle(x, z, (v ? 0.4 : 0.3) * 1.1);
    }
    // dry grass standing out of the snow: the plains, the meadows, the edges of the Wilds
    const nGrass = Math.round(pm * 70 + (1 - fd) * 22 + wm * 18 + rm * 26);
    for (let k = 0; k < nGrass; k++) {
      const [x, z] = sample(); if (!ok(x, z, 0.4)) continue;
      if (vnoise(x * 0.06, z * 0.06) < 0.42) continue;
      const n = 3 + Math.floor(rs() * 4);
      for (let j = 0; j < n; j++) items.push({ t: 'grass', v: 0, x: x + (rs() - 0.5) * 1.6, z: z + (rs() - 0.5) * 1.6, rot: rs() * 6.28, sc: 0.45 + rs() * 0.45 });
    }
    const nShrub = Math.round(6 + fd * 10 + wm * 14 - mm * 6);
    for (let k = 0; k < nShrub; k++) { const [x, z] = sample(); if (!ok(x, z, 1)) continue; items.push({ t: 'shrub', v: 0, x, z, rot: rs() * 6.28, sc: 0.6 + rs() * 0.6 }); }
    for (const it of items) if (it.y === undefined) it.y = terrainHeight(it.x, it.z);
    clutter.set(key, items);
  }
  const FILL_M = 22; // items are listed a little past their range: the shader fades them in
  let lastFill = null;
  function refill(px, pz) {
    for (const list of Object.values(kinds)) for (const k of list) k.n = 0;
    const R = Math.ceil((VIEW + FILL_M) / SECT);
    const si0 = Math.floor(px / SECT), sj0 = Math.floor(pz / SECT);
    for (let i = si0 - R; i <= si0 + R; i++) for (let j = sj0 - R; j <= sj0 + R; j++) {
      const items = clutter.get(i + ',' + j); if (!items) continue;
      for (const it of items) {
        const dx = it.x - px, dz = it.z - pz, d2 = dx * dx + dz * dz, rr = RANGE[it.t] + FILL_M;
        if (d2 > rr * rr) continue;
        const k = kinds[it.t][it.v];
        if (k.n >= k.im.instanceMatrix.count) continue;
        if (it.t === 'rock') { qq.setFromAxisAngle(up, it.rot); pp.set(it.x, it.y - it.sc * 0.22, it.z); ss.setScalar(it.sc); }
        else if (it.t === 'log') { qq.setFromEuler(new THREE.Euler(0, it.rot, it.tilt, 'YXZ')); pp.set(it.x, it.y, it.z); ss.setScalar(1); }
        else if (it.t === 'stump') { qq.setFromAxisAngle(up, it.rot); pp.set(it.x, it.y - 0.05, it.z); ss.setScalar(it.sc); }
        else { qq.setFromAxisAngle(up, it.rot); const h = it.t === 'grass' ? 0.62 * it.sc : 0.85 * it.sc; pp.set(it.x, it.y - 0.06 - h * 0.2, it.z); ss.set(h * (it.t === 'grass' ? 1 : 1.2), h, h * (it.t === 'grass' ? 1 : 1.2)); }
        k.im.setMatrixAt(k.n++, m4.compose(pp, qq, ss));
      }
    }
    for (const list of Object.values(kinds)) for (const k of list) { k.im.count = k.n; k.im.instanceMatrix.needsUpdate = true; k.im.visible = k.n > 0; }
  }

  // ============================================================== discovery and regions
  let region = null, regionT = 0, pendingRegion = null;
  function discover(P) {
    P.found = true;
    if (!store.found.includes(P.p.id)) { store.found.push(P.p.id); save(); }
    ctx.discovered?.(P.p);
  }

  // ============================================================== per-frame
  let frame = 0;
  function update(pos, dt) {
    frame++;
    const px = pos.x, pz = pos.z;
    // grow the clutter of the sector you stand in at once, the rest one per frame
    const si0 = Math.floor(px / SECT), sj0 = Math.floor(pz / SECT);
    let grew = false;
    if (!clutter.has(si0 + ',' + sj0)) { growClutter(si0, sj0); grew = true; }
    else {
      const R = Math.ceil(VIEW / SECT);
      let best = null, bd = 1e9;
      for (let i = si0 - R; i <= si0 + R; i++) for (let j = sj0 - R; j <= sj0 + R; j++) {
        if (clutter.has(i + ',' + j)) continue;
        const d = Math.hypot((i + 0.5) * SECT - px, (j + 0.5) * SECT - pz);
        if (d < VIEW + SECT * 0.7 && d < bd) { bd = d; best = [i, j]; }
      }
      if (best) { growClutter(best[0], best[1]); grew = true; }
    }
    if (grew || !lastFill || Math.hypot(px - lastFill[0], pz - lastFill[1]) > FILL_M - 4) { refill(px, pz); lastFill = [px, pz]; }

    // build the nearest unbuilt place in reach (one every few frames), show the ones in sight
    if (frame % 4 === 0) {
      let best = null, bd = 1e9;
      for (const P of places) {
        const d = Math.hypot(P.p.x - px, P.p.z - pz);
        if (P.group) P.group.visible = d < SHOW_R;
        if (!P.built && d < BUILD_R && d < bd) { bd = d; best = P; }
        if (!P.found && d < P.p.r + 16) discover(P);
      }
      if (best) buildPlace(best);
      for (const s of smokes) s.active = Math.hypot(s.pos.x - px, s.pos.z - pz) < DRAW_R;
      for (const h of halos) h.sprite.visible = Math.hypot(h.sprite.position.x - px, h.sprite.position.z - pz) < DRAW_R;
    }
    // the region you are in, announced once you have been in it a little while
    regionT -= dt;
    if (regionT <= 0) {
      regionT = 0.5;
      const r = Math.hypot(px - cx, pz - cz) < HOME_R ? 'home' : regionAt(px, pz);
      if (r !== region) {
        if (r === pendingRegion) { pendingRegion = null; const first = region !== null; region = r; if (first) ctx.regionChanged?.(r, REGION_NAMES[r] || ''); }
        else pendingRegion = r;
      } else pendingRegion = null;
    }
  }
  // build whatever is already in reach before the first frame (a save far from home)
  function prime(pos) {
    for (const P of places) if (!P.built && Math.hypot(P.p.x - pos.x, P.p.z - pos.z) < BUILD_R) buildPlace(P);
    update(pos, 0);
  }

  // ============================================================== journal and map
  const placesHTML = () => {
    const f = places.filter((P) => P.found);
    if (!f.length) return '';
    const th = store.threads.length;
    return `<div class="e"><h4>Places found (${f.length} of ${places.length})</h4><p>${f.map((P) => P.p.name).join(' · ')}${th ? `<br><br>Red thread: ${th} of ${THREAD_IDS.length} pieces.` : ''}</p></div>`;
  };
  const marks = () => places.filter((P) => P.found).map((P) => ({ x: P.p.x, z: P.p.z, kind: 'p', label: P.p.name }));

  // every place built up front, hidden (the loading screen pays for it once, not the journey)
  function buildAll() { for (const P of places) if (!P.built) { buildPlace(P); P.group.visible = false; } }

  return { group, update, prime, buildAll, places, placesHTML, marks, store, regionNow: () => region, threads: THREAD_IDS };
}
