// Story layer: Chapter I, "The Last Traveler".
// Elias, a former royal cartographer of Eirn, comes back across the border
// eleven winters after he fled, because a letter arrived in the hand of his
// sister Mira, whom he buried. This module owns the story state (flags, the
// journal, the current thought / objective), its save in localStorage, the
// readable texts, the few story objects placed in the world and the chapter
// cards. It talks to the game only through the small ctx object main.js
// passes in, so later chapters can reuse it.
import * as THREE from 'three';
import { terrainHeight, LAYOUT, TRAIL, NORTH_ROAD } from './terrain.js?v=1796937818';
import { Hollow } from './hollow.js?v=1796937818';
import { Traveler } from './character.js?v=1796937818';
import { clamp, damp, angleDiff } from './util.js?v=1796937818';

const SAVE_KEY = 'thelastwinter.save.v1';

// ------------------------------------------------------------------ texts
export const NOTES = {
  mira: ['Elias,',
    'if you are reading this, winter has not ended.',
    'Find me where we first saw the snow.',
    '— Mira'],
  cabin: ['You were in the drift on the lake road, half buried and still walking in your sleep.',
    'The fire is banked, there is bread in the crock and the kettle is full.',
    'Stay off the lake. The ice holds near the shore and nowhere else, and the black water gives nothing back.',
    'Tuva stays with you. I am faster on skis. I will come back when the weather lets me.',
    'You will not remember me, Elias. That is all right. I remember enough for both of us.',
    '— R.'],
  izba: ['Tomas,',
    'The bell at Hollow did not ring on the longest night. Nobody rang it, and in the morning nobody spoke. Not your father, not the Hesketh girls, not the priest. They sit at the windows and watch the road.',
    'I have banked the stove for you. Do not come home through Hollow.',
    '— Mother'],
  shed: ['Day 41. The pack is on the ridge again, three of them, circling wider every night. Tracks at the north fork.',
    'Eleven winters since the king sent the expedition up to the pass. Nine of us went up. Two came down, and only one of us remembers it.',
    'Day 44. Going after the pack at first light. If the cartographer\'s boy ever comes back, the cabin is his.',
    '— R.'],
};

// journal entries: written by Elias, in the order he finds things
export const ENTRIES = {
  letter: { title: 'The letter',
    text: 'It reached me in the south, folded inside a parcel with no sender. Her hand: the hooked y, the o she never closes. Mira has been dead eleven years. I buried an empty box. Now I am going back to Eirn.' },
  rescued: { title: 'The drift',
    text: 'I fell in the snow within sight of the lights. I remember bells, runners creaking, a man humming a song I knew as a boy and cannot name. I woke in a bed that is not mine, with the fire already lit.' },
  rescuedIce: { title: 'The black water',
    text: 'The ice opened under me and the lake took my breath. I remember a hand in my collar, bells, runners creaking, a man humming a song I knew as a boy. I woke in a bed that is not mine, with the fire already lit.' },
  noteR: { title: 'A note signed R.',
    text: 'He knows my name. He says I will not remember him, and he is right. He left me his reindeer, bread, and a warning about the lake.' },
  drawing: { title: 'The drawing over the bed',
    text: 'A child\'s drawing: this cabin, the lake, green lights over the trees, a tall boy in blue holding a small girl in red. Signed with an M, the way she signed every birthday card. I have no memory of this place. Mira was here, and so, it seems, was I.' },
  sign: { title: 'The road to Hollow',
    text: 'A waymark, mostly buried: HOLLOW, and an arrow I cut myself when I surveyed the border roads for the king. On my map this road ran clear to the village. Now it runs into snow.' },
  sled: { title: 'A child\'s sledge',
    text: 'Left by the path, its runners frozen into the drift, a red mitten stuck to the slats. Mira had red mittens. Every child in Eirn had red mittens. I tell myself that twice.' },
  tracks: { title: 'Ski tracks',
    text: 'Two clean furrows and the punched holes of poles, leaving the cabin and running north into the trees. R. went that way. Whoever he is, he means to come back.' },
  izba: { title: 'An unsent letter',
    text: 'In the next house, a letter a mother never sent. Hollow is the next village on the north road. On the longest night its bell fell silent and its people stopped speaking.' },
  shed: { title: 'The hunter\'s logbook',
    text: 'R.\'s logbook, in the shed. Eleven winters ago the king sent an expedition up to the pass: nine went up, two came down. Eleven winters ago I was the king\'s cartographer. Why can I not remember the pass?' },
  knock: { title: 'Knocking',
    text: 'Three knocks at the door in the dead middle of the night. Then three more. Nobody walks to this cabin at night, in this cold, for any good reason.' },
  footprints: { title: 'Small footprints',
    text: 'No one at the door. Small footprints come up to it out of the trees, a child\'s boots or a slight woman\'s. None of them go back.' },
  bell: { title: 'A boot bell',
    text: 'On the step, a tiny brass bell on a red thread: the kind mothers in Eirn sew onto winter boots so a child can be found in the snow. It was warm in my hand, as if someone had been holding it.' },
  map: { title: 'My own map',
    text: 'Under a loose board by the hearth, in a tin wrapped in oilcloth: the survey of the border country I drew for the king. My lettering, my compass rose. And on the north shore of the lake a snowflake, and words scratched out until the paper tore: where M. and I.' },
  morning2: { title: 'The second morning',
    text: 'The knocking did not come back. In daylight the small footprints by the door are gone under fresh snow, as if nobody had ever stood there. The bell is still in my pocket.' },
  wolfprints: { title: 'Wolf prints',
    text: 'Across R.\'s ski tracks, the prints of three wolves, each as big as my palm, walking in single file. Where they cross his line they turn and follow it north.' },
  pole: { title: 'A ski pole',
    text: 'One of his poles, driven upright into the snow beside the track, the basket snapped off. A strip of red wool tied round the grip. A marker left on purpose, or a warning.' },
  camp: { title: 'The hunter\'s camp',
    text: 'A lean-to of spruce boughs in a hollow, a ring of stones, embers still alive under the ash. A man has been living out here for weeks, watching the north.' },
  wolves: { title: 'Frost wolves',
    text: 'Pale wolves, bigger than any I saw in the south, with eyes like ice in sunlight. They will not walk into lantern light, and they come one at a time: one drops low and growls before it springs. The staff turns them. They are not hungry. They were waiting for me.' },
  rowan: { title: 'Rowan',
    text: 'R. is Rowan, a hunter, the man who carried me out of the drift. He says I was here as a boy, with Mira and our father. He says nine went up to the pass for the king and two came down: him, and me. He carried me to the border afterwards. He has never forgiven himself for not going back.' },
  ch3end: { title: 'Toward Hollow',
    text: 'When I told him about Mira\'s letter he went quiet for a long time. Then he said: "Then it has started again." In Hollow, the bell-ringer Anwen still speaks, the only one who does. We go tomorrow.' },
  road: { title: 'The old north road',
    text: 'Rowan walked ahead the whole way and never once looked at the trees. My father had this road widened for the survey carts. Now it is two ruts under the snow, and the forest leans in over it.' },
  hollow: { title: 'Hollow',
    text: 'Six houses round a square, smoke from four chimneys, a bell tower at the head of it all. Every door has someone standing in it. Nobody calls out. Nobody looks away.' },
  silent: { title: 'The people of Hollow',
    text: 'They are not asleep and they are not afraid. They watch me the way you watch weather coming. When I spoke to the boy at the well, he put a finger to his lips, very gently, as if I were the child.' },
  slate: { title: 'A slate by a door',
    text: 'Chalk, in a grown hand: DON\'T LET HER RING IT. Under it, smaller, a child\'s letters: she has to.' },
  rope: { title: 'The bell rope',
    text: 'The rope has been cut a good way up, clean, with a knife. The rest lies coiled in the snow under the tower as if somebody took care over it. The bell hangs perfectly still.' },
  whisper: { title: 'Up in the tower',
    text: 'At the same moment every head in Hollow turned to the bell tower. A lantern was lit up there. A woman\'s whisper came down to me, so soft it could have been the wind: "Cartographer. Up here. Quietly."' },
  chapterEnd: { title: 'The first night',
    text: 'The storm has gone north. The cabin is the only warm place for leagues, and the only place in Eirn that seems to remember me. Where did we first see the snow, Mira?' },
};

const OBJECTIVES = {
  start: 'Reach the lights at the edge of the forest before the storm closes in.',
  wake: 'Someone carried me here. Find out who.',
  look: 'R. knew me. Mira was here. Look around the cabin and the houses near it.',
  rest: 'Read what the others left behind. When night comes, rest by the fire.',
  knock: 'Someone is knocking at the door. At this hour, in this cold.',
  outside: 'Nobody there. Something glints on the step.',
  floor: 'The knocking is under the floor now, by the hearth.',
  quiet: 'It has gone quiet. Study the map, then sleep if you can.',
  ch3: 'R.\'s ski tracks run north into the trees. Follow them before the snow does.',
  ch3b: 'Something else walks beside his tracks now. Keep following them north.',
  camp: 'A camp in a hollow. The embers are warm. Where is R.?',
  fight: 'Wolves. Keep the light between you and them.',
  talk: 'Talk to the hunter by the fire.',
  ch4: 'Rowan says Anwen, the bell-ringer at Hollow, still speaks. Rest at the cabin. Tomorrow, Hollow.',
  ch4a: 'Rowan is waiting by the cabin. Walk with him up the old road to Hollow.',
  ch4b: 'Hollow. Nobody speaks. Look around, and find Anwen.',
  ch5: 'Someone is waiting at the top of the bell tower.',
};
const CHAPTERS = { 1: ['Chapter I', 'The Last Traveler'], 2: ['Chapter II', 'The Border Cabin'], 3: ['Chapter III', 'Tracks in the Snow'], 4: ['Chapter IV', 'The Voiceless Village'], 5: ['Chapter V', 'The Last Bell'] };

// Elias's first thought when he looks at a story object outdoors
const THOUGHTS = {
  sign: 'HOLLOW. I cut that arrow myself, eleven winters ago.',
  sled: 'A red mitten, frozen to the slats. Every child in Eirn had red mittens.',
  tracks: 'Ski tracks, heading north into the trees. R. went this way.',
  drawing: 'A cabin, a lake, green lights. A tall boy and a small girl in red. Signed M.',
  footprints: 'No one. Small footprints come to the door out of the trees. None go back.',
  bell: 'A child\'s boot bell, on a red thread. It is warm.',
  board: 'The board comes up easily, as if someone has done this before. A tin box, wrapped in oilcloth.',
  tin: 'My map. My own hand.',
  wolfprints: 'Wolf prints, big as my palm. Three of them, and they turn to follow his line.',
  pole: 'His pole, driven into the snow. Red wool tied to the grip.',
  camp: 'Embers, still warm. He was here this morning.',
  woman: 'A woman in a red shawl, in her doorway. Her eyes follow me. Her mouth does not open.',
  oldman: 'An old man on the bench, snow on his knees. He has been sitting here since before it snowed.',
  boy: 'I say hello to the boy at the well. He puts a finger to his lips, very gently.',
  slate: 'Chalk on a slate: DON\'T LET HER RING IT. And under it, smaller: she has to.',
  rope: 'The bell rope, cut high up with a knife. The rest is coiled neatly in the snow.',
};

// what Rowan says on the road to Hollow, by waypoint
const ROAD_LINES = {
  2: 'Your father had this road widened for the survey carts. You rode on the last one, asleep on the theodolite case.',
  4: 'Listen. No dogs, no axes. Hollow is never this quiet before noon.',
  6: 'Whatever you see up there, don\'t try to make them speak. Anwen made me promise that.',
};
// what Rowan says by the fire. Lines are [who, text]; a choice is ['?', [label, branch], ...]
const TALK = {
  main: [
    ['R', 'You followed my tracks. Good. Your head is clearer than your feet were.'],
    ['E', 'You are R. You pulled me out of the snow.'],
    ['R', 'Rowan. Twice now, if you count the first time. You were a good deal smaller then.'],
    ['?', ['Ask about Mira', 'mira'], ['Ask about the expedition', 'pass']],
  ],
  mira: [
    ['R', 'Your sister. Red mittens, and a voice you could hear clear across the lake.'],
    ['R', 'Your father brought you both up here every winter he was surveying. You two would sit on the north shore and wait for the first snow, as if it were a ship coming in.'],
    ['E', 'I don\'t remember any of it.'],
    ['R', 'No. None of you came down remembering.'],
    ['?', ['Ask about the expedition', 'pass'], ['Tell him about the letter', 'letter']],
  ],
  pass: [
    ['R', 'King Odran sent nine of us up to the pass, the winter the snow never stopped. Your father led it. You drew the maps.'],
    ['R', 'Two of us came down. You walked out of the white with no name in your head and a map inside your coat. I carried you to the border and never told the king where you had gone.'],
    ['E', 'And the other seven?'],
    ['R', 'I should have gone back up for them. I didn\'t. That is the whole of it, and I have had eleven winters to make it sound better.'],
    ['?', ['Ask about Mira', 'mira'], ['Tell him about the letter', 'letter']],
  ],
  letter: [
    ['E', 'Mira wrote to me. This winter. Her hand, her hooked y. "Find me where we first saw the snow."'],
    ['R', '...'],
    ['R', 'Then it has started again.'],
    ['R', 'Hollow\'s bell did not ring on the longest night. Since then nobody in Hollow has said a word, and the wolves have come down off the pass. They don\'t come down for nothing.'],
    ['E', 'What do you want from me?'],
    ['R', 'Nothing you owe me. But Anwen, the bell-ringer at Hollow, still talks. The only one there who does. If anyone knows where a dead girl\'s letter came from, it is her.'],
    ['R', 'Go back to the cabin and sleep. I will keep the wolves busy tonight. In the morning we take the old road to Hollow.'],
  ],
  after: [
    ['R', 'Sleep, cartographer. Hollow is two leagues, and they are not easy ones.'],
  ],
};

// the route R. took when he left on skis
const SKI_ROUTE = TRAIL;
// where the wolves crossed his trail, and where he left a pole standing
const PRINTS_AT = [40.5, -50], POLE_AT = [52.6, -99];
const CAMP = LAYOUT.camp;

// ------------------------------------------------------------------ story
export class Story {
  constructor(ctx) {
    this.ctx = ctx; // { scene, T, deep, settlement, physics, toast, openNote, audio }
    this.flags = {};
    this.entries = [];
    this.objective = 'start';
    this.chapter = 1;
    this.cardT = -1;
    this.pendingLetter = -1;
    this.saved = this.load();
    this.ui = {
      journal: document.getElementById('journal'),
      book: document.querySelector('#journal .book'),
      chapter: document.getElementById('chapter'),
      jtag: document.getElementById('jtag'),
    };
    this.buildProps();
  }

  // ---------------------------------------------------------------- save
  // the story's part of the save (save.js keeps it, with everything else, in version 2;
  // version 1 is still written alongside so an older copy of the game can read it)
  load() {
    const v2 = this.ctx.saveGame?.data?.story;
    if (v2 && v2.flags) return { v: 1, ...v2 };
    try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s && s.v === 1 ? s : null; } catch (e) { return null; }
  }
  save() {
    const s = { chapter: this.chapter, flags: this.flags, entries: this.entries, objective: this.objective };
    this.ctx.saveGame?.setStory(s);
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, ...s })); } catch (e) { /* private mode: play on without saving */ }
  }
  get canContinue() { return !!(this.saved && this.saved.flags && this.saved.flags.rescued); }
  clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } this.ctx.saveGame?.clear(); this.saved = null; }
  restore() {
    const s = this.saved; if (!s) return;
    this.flags = { ...s.flags }; this.entries = [...s.entries]; this.objective = s.objective; this.chapter = s.chapter;
    if (this.flags.rescued) this.afterRescue(false);
    if (this.flags.map) this.showMapButton();
    this.setBoard(this.flags.map ? 1 : 0);
    if (this.flags.ch2done) this.setupCh3();
    if (this.flags.ch4) this.setupCh4();
  }
  showMapButton() { document.getElementById('mapBtn')?.classList.add('on'); }

  // ---------------------------------------------------------------- journal
  add(key, quiet = false) {
    if (this.entries.includes(key)) return false;
    this.entries.push(key);
    if (!quiet) {
      this.ctx.audio.pencil?.();
      const tag = this.ui.jtag;
      if (tag) { tag.classList.remove('on'); void tag.offsetWidth; tag.classList.add('on'); clearTimeout(this.tagTO); this.tagTO = setTimeout(() => tag.classList.remove('on'), 3200); }
    }
    this.save();
    return true;
  }
  setObjective(k) { this.objective = k; this.save(); }
  get chapterLabel() { const [a, b] = CHAPTERS[(this.saved && this.saved.chapter) || this.chapter] || CHAPTERS[1]; return `${a} · ${b}`; }
  get objectiveText() { return OBJECTIVES[this.objective] || ''; }
  // where the current objective points, for the mini map; null when it is right here or nowhere in particular
  target() {
    const o = this.objective, P = this.ctx.player, f = this.flags, cab = LAYOUT.cabin;
    const near = (x, z, r) => Math.hypot(P.x - x, P.z - z) < r;
    const at = (x, z, label) => ({ x, z, label });
    if (['start', 'wake', 'look', 'rest', 'knock', 'floor', 'quiet', 'ch4'].includes(o)) return near(cab.x, cab.z, 14) ? null : at(cab.x, cab.z + 4, 'the cabin');
    if (o === 'outside') return at(cab.x, cab.z + 4, 'the door');
    if (o === 'ch3' || o === 'ch3b') { // the next stretch of his ski tracks
      let bi = 0, bd = 1e9;
      SKI_ROUTE.forEach(([x, z], i) => { const d = Math.hypot(P.x - x, P.z - z); if (d < bd) { bd = d; bi = i; } });
      const [x, z] = SKI_ROUTE[Math.min(SKI_ROUTE.length - 1, bi + (bd < 12 ? 2 : 0))];
      return at(x, z, 'his tracks');
    }
    if (o === 'camp') return at(CAMP.x, CAMP.z, 'the camp');
    if ((o === 'talk' || o === 'ch4a') && this.rowanPos && this.rowan?.root.visible) return at(this.rowanPos.x, this.rowanPos.z, 'Rowan');
    if (o === 'ch4b' && this.hollowIts) {
      const left = this.hollowIts.filter((it) => !(f['saw_' + it.key] || f[it.key]));
      let best = null, bd = 1e9;
      for (const it of left) { const d = Math.hypot(P.x - it.pos.x, P.z - it.pos.z); if (d < bd) { bd = d; best = it; } }
      if (best) return at(best.pos.x, best.pos.z, '?');
      return at(LAYOUT.hollow.x, LAYOUT.hollow.z, 'Hollow');
    }
    if (o === 'ch5' && this.hollow) return at(this.hollow.tower.x, this.hollow.tower.z, 'the tower');
    return null;
  }
  journalHTML() {
    const list = this.entries.slice().reverse().map((k) => ENTRIES[k]).filter(Boolean)
      .map((e) => `<div class="e"><h4>${e.title}</h4><p>${e.text}</p></div>`).join('');
    const [ct, cn] = CHAPTERS[this.chapter] || CHAPTERS[1];
    return `<div class="head"><span>${ct}</span>${cn}</div>
      <div class="obj">${OBJECTIVES[this.objective] || ''}</div>
      <div class="list">${list || '<p class="none">Nothing written yet.</p>'}${this.extraJournal ? this.extraJournal() : ''}</div>
      <div class="close">PRESS J OR CLICK TO CLOSE</div>`;
  }
  openJournal() { this.ui.book.innerHTML = this.journalHTML(); this.ui.journal.classList.add('on'); this.ui.book.scrollTop = 0; }
  closeJournal() { this.ui.journal.classList.remove('on'); }

  // ---------------------------------------------------------------- chapter cards
  card(top, bottom, dur = 5.5) {
    const c = this.ui.chapter; if (!c) return;
    c.innerHTML = `<span>${top}</span>${bottom}`;
    c.classList.add('on');
    clearTimeout(this.cardTO);
    this.cardTO = setTimeout(() => c.classList.remove('on'), dur * 1000);
  }

  // ---------------------------------------------------------------- beats
  onBegin(withLetter) {
    this.flags.started = true;
    if (withLetter) this.pendingLetter = 1.6; // let the camera settle, then he reads it again
    else { this.add('letter', true); this.card('Chapter I', 'The Last Traveler'); }
  }
  onNoteClosed(id) {
    if (id === 'mira' && !this.flags.letterRead) {
      this.flags.letterRead = true;
      this.add('letter', true);
      if (!this.flags.rescued) { this.setObjective('start'); this.card('Chapter I', 'The Last Traveler'); }
    } else if (id === 'cabin' && this.add('noteR')) { this.flags.noteR = true; this.progress(); }
    else if (id === 'izba') this.add('izba');
    else if (id === 'shed') this.add('shed');
    else if (ENTRIES['n_' + id]) this.add('n_' + id);
  }
  onRescued(mode) {
    if (this.flags.rescued) return;
    this.flags.rescued = true;
    this.add(mode === 'drown' ? 'rescuedIce' : 'rescued', true);
    this.setObjective('wake');
    this.afterRescue(true);
  }
  afterRescue() {
    // R. left on skis: his tracks lead away from the door, and you can follow them
    if (!this.tracksIt) {
      const [x, z] = SKI_ROUTE[2];
      this.tracksIt = { id: 'story', key: 'tracks', label: 'Look at the tracks', pos: new THREE.Vector3(x, terrainHeight(x, z) + 1, z), radius: 1.8 };
      this.ctx.settlement.interact.push(this.tracksIt);
    }
    this.stampSkis();
  }
  // a fresh snowfall wipes the trail map; R.'s tracks are older than it, so they stay
  restamp() { if (this.flags.rescued) this.stampSkis(); if (this.flags.ch2done) this.stampWolfCrossing(); if (this.flags.ch3done) this.stampRoad(); }
  stampSkis() {
    const deep = this.ctx.deep;
    const pts = [];
    for (let i = 0; i < SKI_ROUTE.length - 1; i++) {
      const [ax, az] = SKI_ROUTE[i], [bx, bz] = SKI_ROUTE[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      for (let d = 0; d < L; d += 0.5) {
        const u = d / L;
        // gentle curves between the points
        const ox = Math.sin((i + u) * 1.7) * 0.6, oz = Math.cos((i + u) * 1.3) * 0.4;
        pts.push([ax + (bx - ax) * u + ox, az + (bz - az) * u + oz]);
      }
    }
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
      const fx = dx / L, fz = dz / L, rx = fz, rz = -fx;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      for (const s of [-1, 1]) deep.stamp(mx + rx * s * 0.11, mz + rz * s * 0.11, fx, fz, 0.05, L / 2 + 0.06, 0.5, 2);
      if (i % 3 === 0) for (const s of [-1, 1]) deep.stamp(bx + rx * s * 0.55, bz + rz * s * 0.55, 0, 1, 0.04, 0.04, 0.6, 1);
    }
  }
  progress() {
    if (this.flags.noteR || this.flags.drawing) { if (this.objective === 'wake') this.setObjective('look'); }
    if (this.flags.noteR && this.flags.drawing && !this.flags.ch1done) {
      this.flags.ch1done = true;
      this.add('chapterEnd', true);
      this.setObjective('rest');
      this.ctx.audio.chapterChord?.();
      this.endCardIn = 4.5; // after the thought fades
    }
  }

  interact(key) {
    const thought = THOUGHTS[key];
    if (thought && key !== 'footprints') this.ctx.toast(thought, 5.5);
    if (key === 'bell') return this.takeBell();
    if (key === 'board') return this.pryBoard();
    if (key === 'tin') return this.takeTin();
    if (key === 'rowan') return this.talkToRowan();
    if (key === 'wolfprints' || key === 'pole') { if (this.add(key)) { this.flags[key] = true; if (this.objective === 'ch3') this.setObjective('ch3b'); } return; }
    if (['woman', 'oldman', 'boy'].includes(key)) { this.flags['saw_' + key] = true; this.add('silent'); this.ctx.audio.pencil?.(); return this.hollowProgress(); }
    if (key === 'slate' || key === 'rope') { if (this.add(key)) this.flags[key] = true; return this.hollowProgress(); }
    if (key === 'camp') { this.ctx.warm?.(); if (this.add('camp')) this.flags.camp = true; return; }
    if (key === 'drawing') { if (this.add('drawing')) { this.flags.drawing = true; this.ctx.audio.musicPhrase?.(); this.progress(); } }
    else if (this.add(key)) this.flags[key] = true;
  }

  update(dt, state) {
    if (this.pendingLetter > 0 && state === 'play') {
      this.pendingLetter -= dt;
      if (this.pendingLetter <= 0) this.ctx.openNote('mira');
    }
    if (this.night && state === 'play') this.updateNight(dt);
    if (this.c3 && dt > 0 && !this.c4) this.updateCh3(dt, state);
    if (this.c4 && dt > 0) this.updateCh4(dt, state);
    if (this.hollow && dt > 0) this.hollow.update(dt, this.ctx.time(), this.ctx.player);
    if (this.boardK !== undefined && this.boardK < this.boardTarget) this.setBoard(Math.min(this.boardTarget, this.boardK + dt * 1.6));
    if (this.endCardIn > 0) { this.endCardIn -= dt; if (this.endCardIn <= 0) { const [ct, cn] = CHAPTERS[this.endChapter || 1]; this.card('End of ' + ct, cn, 6.5); } }
    if (this.nextCardIn > 0 && state === 'play') { this.nextCardIn -= dt; if (this.nextCardIn <= 0) { const [ct, cn] = CHAPTERS[this.chapter]; this.card(ct, cn, 5.5); } }
  }

  // ---------------------------------------------------------------- chapter II: the border cabin
  // the first night after chapter I, in the cabin's bed, is interrupted by knocking
  knockNightDue(indoorIdx) { return !!this.flags.ch1done && !this.flags.ch2done && !this.flags.map && !this.night && indoorIdx === 0; }
  canSleep() { return !this.night || this.night.phase === 'quiet'; }
  startKnockNight() {
    this.chapter = 2;
    this.night = { phase: 'door', knockT: 1.4, floorKnocks: 0 };
    const cab = this.ctx.settlement.cabin;
    if (cab.door.open) this.ctx.settlement.toggleDoor(cab.door);
    this.card('Chapter II', 'The Border Cabin');
    this.add('knock', true);
    this.setObjective('knock');
    this.stampVisitor();
    this.bellMesh.visible = true;
    if (!this.ctx.settlement.interact.includes(this.bellIt)) this.ctx.settlement.interact.push(this.bellIt);
  }
  // the visitor's prints: out of the trees, up to the step, and no further
  stampVisitor() {
    const deep = this.ctx.deep, c = this.ctx.settlement.cabin;
    const loc = [[c.doorU + 0.1, c.D / 2 + 1.0], [c.doorU - 1.5, c.D / 2 + 6], [c.doorU - 5, c.D / 2 + 12], [c.doorU - 7, c.D / 2 + 19], [c.doorU - 12, c.D / 2 + 27], [c.doorU - 15, c.D / 2 + 34]];
    const W = loc.map(([x, z]) => this.cabinToWorld(x, z));
    let side = 1;
    for (let i = W.length - 1; i > 0; i--) {
      const a = W[i], b = W[i - 1];
      const L = Math.hypot(b.x - a.x, b.z - a.z), fx = (b.x - a.x) / L, fz = (b.z - a.z) / L;
      for (let d = 0; d < L; d += 0.52) {
        side = -side;
        const x = a.x + fx * d + fz * side * 0.09, z = a.z + fz * d - fx * side * 0.09;
        deep.stamp(x, z, fx, fz, 0.045, 0.1, 0.8, 0);
      }
    }
  }
  cabinToWorld(x, z, y = 0) { return new THREE.Vector3(x, this.ctx.settlement.cabin.FL + y, z).applyMatrix4(this.ctx.settlement.cabin.root.matrixWorld); }
  knockAt(pos, muffled) {
    const cam = this.ctx.camera;
    const d = cam.position.distanceTo(pos);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const dir = pos.clone().sub(cam.position).normalize();
    this.ctx.audio.knock?.({ gain: Math.max(0.12, Math.min(1, 1.5 - d / 14)) * (muffled ? 0.9 : 1), pan: Math.max(-1, Math.min(1, dir.dot(right))) * 0.7, n: 3, muffled });
  }
  updateNight(dt) {
    const N = this.night, c = this.ctx.settlement.cabin, P = this.ctx.player;
    N.knockT -= dt;
    if (N.phase === 'door') {
      if (N.knockT <= 0) { N.knockT = 7.5 + Math.random() * 3; this.knockAt(c.door.pos, false); }
      if (c.door.open) { N.phase = 'outside'; this.setObjective('outside'); }
    } else if (N.phase === 'outside') {
      const step = this.cabinToWorld(c.doorU, c.D / 2 + 1.2);
      if (!this.flags.footprints && Math.hypot(P.x - step.x, P.z - step.z) < 3.2) {
        this.flags.footprints = true;
        this.ctx.toast(THOUGHTS.footprints, 6);
        this.add('footprints');
      }
    } else if (N.phase === 'floor') {
      if (N.knockT <= 0) {
        N.knockT = 6 + Math.random() * 2.5;
        this.knockAt(this.cabinToWorld(this.boardLocal.x, this.boardLocal.z, -0.2), true);
        N.floorKnocks++;
        const inside = this.ctx.settlement.indoorAt(P) === 0;
        if (inside && !N.toldFloor) { N.toldFloor = true; this.ctx.toast('Knocking again. Not at the door: under the floor, by the hearth.', 5.5); }
      }
    }
  }
  takeBell() {
    if (!this.night || this.flags.bell) return;
    this.flags.bell = true;
    this.bellMesh.visible = false;
    this.ctx.settlement.interact.splice(this.ctx.settlement.interact.indexOf(this.bellIt), 1);
    this.ctx.audio.tinkle?.();
    this.add('bell');
    if (!this.flags.footprints) { this.flags.footprints = true; this.add('footprints', true); }
    this.night.phase = 'floor'; this.night.knockT = 5;
    this.setObjective('floor');
    if (!this.ctx.settlement.interact.includes(this.boardIt)) this.ctx.settlement.interact.push(this.boardIt);
  }
  pryBoard() {
    if (this.boardTarget >= 1) return;
    this.boardTarget = 1; this.boardK = this.boardK || 0;
    this.ctx.audio.creakBoard?.();
    if (this.night) this.night.knockT = 1e9; // it stops the moment the board comes up
    this.boardIt.key = 'tin'; this.boardIt.label = 'Take the tin box';
  }
  takeTin() {
    this.flags.map = true;
    this.tin.visible = false;
    const I = this.ctx.settlement.interact; I.splice(I.indexOf(this.boardIt), 1);
    this.add('map');
    this.ctx.audio.musicPhrase?.();
    this.showMapButton();
    if (this.night) { this.night.phase = 'quiet'; this.setObjective('quiet'); }
    setTimeout(() => this.ctx.openMap?.(), 900);
  }
  // board: 0 = in the floor, 1 = levered up and leaning on its neighbour
  setBoard(k) {
    this.boardK = k; if (this.boardTarget === undefined || k >= 1) this.boardTarget = k;
    if (!this.boardPivot) return;
    this.boardPivot.rotation.x = k * 1.9;
    this.tin.visible = k > 0.4 && !this.flags.map;
  }
  onMorning() {
    if (this.flags.ch3done && !this.flags.ch4) return this.startCh4();
    if (!this.night || this.night.phase !== 'quiet') return;
    this.night = null;
    this.flags.ch2done = true;
    this.add('morning2', true);
    this.chapter = 3;
    this.setObjective('ch3');
    this.ctx.audio.chapterChord?.();
    this.endChapter = 2; this.endCardIn = 2.5;
    this.nextCardIn = 9.5;
    this.setupCh3();
    this.save();
  }

  // ---------------------------------------------------------------- chapter III: tracks in the snow
  setupCh3() {
    const I = this.ctx.settlement.interact;
    for (const it of [this.printsIt, this.poleIt, this.campIt]) if (!I.includes(it)) I.push(it);
    this.c3 = this.c3 || { phase: this.flags.ch3done ? 'done' : this.flags.fought ? 'talk' : 'trail', t: 0, restampT: 30 };
    this.stampWolfCrossing();
    this.campLit = true;
    if (this.flags.fought) this.placeRowanAtFire();
  }
  stampWolfCrossing() {
    // three wolves in single file, out of the west, turning north along his line
    const deep = this.ctx.deep;
    const pts = [[18, -47], [26, -49], [33, -50.5], [39, -50], [42, -54], [44.5, -60], [46.5, -68]];
    for (let w = 0; w < 3; w++) {
      let side = 1;
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const L = Math.hypot(bx - ax, bz - az), fx = (bx - ax) / L, fz = (bz - az) / L;
        for (let d = (w * 0.37) % 0.75; d < L; d += 0.75) {
          side = -side;
          const o = (w - 1) * 0.35;
          deep.stamp(ax + fx * d + fz * (side * 0.12 + o), az + fz * d - fx * (side * 0.12 + o), fx, fz, 0.055, 0.065, 0.7, 1);
        }
      }
    }
  }
  updateCh3(dt, state) {
    const C = this.c3, P = this.ctx.player, cb = this.ctx.combat;
    // the fire in the camp: a warm point of light when you are near
    const dc = Math.hypot(P.x - CAMP.x, P.z - CAMP.z);
    this.emberMat.emissiveIntensity = 0.9 + Math.sin(this.ctx.time() * 9) * 0.25 + Math.random() * 0.15;
    cb.ambientLight = dc < 45 ? { pos: this.firePos, intensity: (1.6 + Math.sin(this.ctx.time() * 11) * 0.25 + Math.random() * 0.2) * (this.fireUp || 0.55), distance: 10 } : null;
    if (this.rowan.root.visible) this.updateRowan(dt);
    if ((C.restampT -= dt) <= 0) { C.restampT = 40; this.restamp(); }
    if (state !== 'play') return;
    C.t += dt;
    const tut = (html) => this.ctx.tut(html);
    switch (C.phase) {
      case 'trail':
        if (dc < 14) {
          C.phase = 'howl'; C.t = 0;
          if (this.add('camp')) this.flags.camp = true;
          this.setObjective('camp');
          this.ctx.audio.wolfChorus?.(0.2, 4, 0.25);
          this.ctx.toast('Howling, close. Not on the pass: here, in the trees around the camp.', 5);
        }
        break;
      case 'howl':
        if (C.t > 4.5) {
          C.phase = 'w1'; C.t = 0; C.learned = 0; C.sawLunge = false;
          this.setObjective('fight');
          cb.allowAttack = false;
          cb.spawnWave(1, 2, Math.atan2(CAMP.x - P.x, CAMP.z - P.z) + 0.3, P);
          tut('hold <b>RIGHT CLICK</b> or <b>F</b> raise the lantern');
        }
        break;
      case 'w1': {
        // one wolf, to learn on: first the lantern, then the staff, then the spring aside
        if (cb.lanternUp && cb.wolves[0].fear > 0.5) C.learned += dt;
        if (!cb.allowAttack && (C.learned > 1.5 || C.t > 9)) {
          cb.allowAttack = true;
          tut('it will come in low: <b>LEFT CLICK</b> strike with the staff');
        }
        if (!C.sawLunge && cb.wolves.some((w) => w.mode === 'windup')) {
          C.sawLunge = true;
          tut('it drops and growls before it springs: <b>SPACE</b> spring aside');
        }
        if (!cb.alive.length) {
          C.phase = 'gap'; C.t = 0; tut('');
          this.ctx.toast('It runs. Not far: the others are still out there.', 4.5);
        }
        break;
      }
      case 'gap':
        if (C.t > 5.5 && !cb.wolves.some((w) => w.mode === 'flee')) {
          C.phase = 'w2'; C.t = 0;
          const a = Math.random() * Math.PI * 2;
          cb.spawnWave(2, 2, a, P);
          // the second comes in from the other side
          const w = cb.wolves.filter((x) => x.mode === 'enter');
          if (w[1]) { const b = a + Math.PI; w[1].spawn(P.x + Math.sin(b) * 22, P.z + Math.cos(b) * 22, 2); }
          this.ctx.audio.wolf?.({ dist: 0.2, gain: 0.8 });
          tut('two of them: keep turning, keep the light on the nearest one');
          C.tutOff = 6;
        }
        break;
      case 'w2':
        if (C.tutOff > 0 && (C.tutOff -= dt) <= 0) tut('');
        if (!cb.alive.length) { C.phase = 'rowan'; C.t = 0; tut(''); this.rowanArrives(); }
        break;
      case 'rowan':
        if (!cb.anyVisible && cb.active) cb.end();
        break;
    }
  }
  // wolves gone (or Elias down): Rowan walks in out of the trees with his lantern
  rowanArrives(downed) {
    const P = this.ctx.player, R = this.rowan;
    this.flags.fought = true;
    if (this.add('wolves')) this.flags.wolves = true;
    this.setObjective('talk');
    this.ctx.combat.scatter();
    const a = Math.atan2(P.x - CAMP.x, P.z - CAMP.z) + Math.PI * 0.7;
    if (downed) this.placeRowanAtFire();
    else {
      const x = CAMP.x + Math.sin(a) * 20, z = CAMP.z + Math.cos(a) * 20;
      R.root.visible = true; this.rowanPos.set(x, terrainHeight(x, z), z);
      this.rowanGoal = this.rowanSpot.clone();
      this.ctx.audio.bell?.(0.5);
      this.ctx.toast('A lantern between the trees, and a man\'s voice, calling the wolves off like dogs.', 5.5);
    }
    if (!this.ctx.settlement.interact.includes(this.rowanIt)) this.ctx.settlement.interact.push(this.rowanIt);
    this.c3.phase = 'talk';
    this.save();
  }
  placeRowanAtFire() {
    const R = this.rowan;
    R.root.visible = true; this.rowanPos.copy(this.rowanSpot); this.rowanGoal = null;
    this.skis.visible = true;
    if (this.flags.met) this.rowanIt.label = 'Talk to Rowan';
    if (!this.ctx.settlement.interact.includes(this.rowanIt)) this.ctx.settlement.interact.push(this.rowanIt);
  }
  // called by main when the wolves have worn Elias down
  onDowned() {
    this.flags.downed = true;
    this.rowanArrives(true);
    this.ctx.combat.end();
    this.ctx.tut('');
  }
  updateRowan(dt) {
    const R = this.rowan, A = this.rowanArgs, P = this.ctx.player;
    let speed = 0;
    if (this.rowanGoal) {
      const dx = this.rowanGoal.x - this.rowanPos.x, dz = this.rowanGoal.z - this.rowanPos.z, d = Math.hypot(dx, dz);
      if (d < 0.25) { this.rowanGoal = null; if (!this.c4) this.skis.visible = true; this.ctx.audio.footstep?.('snow', 0.6); }
      else {
        speed = Math.min(this.c4 ? 2.1 : 1.6, d * 1.5);
        this.rowanH += clamp(angleDiff(this.rowanH, Math.atan2(dx, dz)), -3 * dt, 3 * dt);
        this.rowanPos.x += Math.sin(this.rowanH) * speed * dt; this.rowanPos.z += Math.cos(this.rowanH) * speed * dt;
      }
    } else {
      // turn to whoever he is talking to
      const want = Math.atan2(P.x - this.rowanPos.x, P.z - this.rowanPos.z);
      if (Math.hypot(P.x - this.rowanPos.x, P.z - this.rowanPos.z) < 9) this.rowanH += clamp(angleDiff(this.rowanH, want), -2 * dt, 2 * dt);
    }
    this.rowanPos.y = terrainHeight(this.rowanPos.x, this.rowanPos.z);
    R.root.position.set(this.rowanPos.x, this.rowanPos.y - 0.12, this.rowanPos.z);
    R.root.rotation.y = this.rowanH;
    A.speed = damp(A.speed, speed, 6, dt); A.time = this.ctx.time();
    const ev = R.update(dt, A);
    const L = R.arms.L;
    L.shoulder.rotation.x = -0.6 + Math.sin(A.time * 2.2) * 0.04; L.shoulder.rotation.z = 0.12; L.elbow.rotation.x = -0.5;
    for (const e of ev) if (e === 'L' || e === 'R') this.ctx.deep.foot(e, R.footWorld(e, this.tmpV), this.rowanH);
    this.rowanIt.pos.set(this.rowanPos.x, this.rowanPos.y + 1, this.rowanPos.z);
  }
  // ---- talking by the fire
  talkToRowan() {
    if (this.rowanGoal) { this.rowanGoal = null; this.skis.visible = true; } // he stops where he is
    const done = this.flags.ch3done;
    const lines = done ? TALK.after.slice() : TALK.main.slice();
    if (!done && this.flags.downed) lines[0] = ['R', 'Easy. Stay down a moment. They have gone, and they took nothing that won\'t mend.'];
    this.talk = { lines, i: 0, seen: new Set(['main']), done };
    this.ctx.setTalking(true, this.rowanPos);
    this.renderTalk();
  }
  renderTalk() {
    const T = this.talk, el = document.getElementById('talk'), ln = T.lines[T.i];
    if (ln[0] === '?') {
      const opts = ln.slice(1).filter(([, k]) => !T.seen.has(k));
      T.opts = opts.length ? opts : [['Tell him about the letter', 'letter']];
      el.innerHTML = `<div class="who e">Elias</div><div class="ch">${T.opts.map(([l], n) => `<button data-n="${n}"><b>${n + 1}</b>${l}</button>`).join('')}</div>`;
      el.querySelectorAll('button').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); this.talkInput('choice', +b.dataset.n); }));
    } else {
      T.opts = null;
      const who = ln[0] === 'R' ? (this.flags.met || T.i > 1 || T.done ? 'Rowan' : 'The hunter') : 'Elias';
      el.innerHTML = `<div class="who ${ln[0] === 'E' ? 'e' : ''}">${who}</div><div class="line">${ln[1]}</div><div class="more">E / CLICK</div>`;
    }
    el.classList.add('on');
  }
  talkInput(kind, n = 0) {
    const T = this.talk; if (!T) return;
    if (T.opts) {
      if (kind !== 'choice' || !T.opts[n]) return;
      const k = T.opts[n][1];
      T.seen.add(k);
      if (k === 'mira') this.flags.heardMira = true;
      if (k === 'pass') this.flags.heardPass = true;
      T.lines = TALK[k].slice(); T.i = 0;
      this.ctx.audio.pencil?.();
      return this.renderTalk();
    }
    if (kind === 'choice') return;
    T.i++;
    if (T.i === 3) this.flags.met = true;
    if (T.i >= T.lines.length) return this.endTalk();
    this.renderTalk();
  }
  endTalk() {
    const T = this.talk; this.talk = null;
    document.getElementById('talk').classList.remove('on');
    this.ctx.setTalking(false);
    if (T.done || this.flags.ch3done) return;
    this.flags.ch3done = true; this.flags.met = true;
    this.rowanIt.label = 'Talk to Rowan';
    this.add('rowan', true);
    this.add('ch3end');
    this.chapter = 4;
    this.setObjective('ch4');
    this.c3.phase = 'done';
    this.ctx.audio.chapterChord?.();
    this.endChapter = 3; this.endCardIn = 2.0;
    this.save();
  }


  // ---------------------------------------------------------------- chapter IV: the voiceless village
  startCh4() {
    this.flags.ch4 = true;
    this.chapter = 4;
    this.setObjective('ch4a');
    this.c4 = null;
    this.setupCh4();
    this.nextCardIn = 3.5;
    this.save();
  }
  setupCh4() {
    const I = this.ctx.settlement.interact, H = this.hollow;
    const P = (v, key, label, r = 1.7) => ({ id: 'story', key, label, pos: new THREE.Vector3(v.x, terrainHeight(v.x, v.z) + 1, v.z), radius: r });
    if (!this.hollowIts) {
      this.hollowIts = [
        P(H.woman.pos, 'woman', 'Look at the woman in the doorway', 2.2), P(H.oldman.pos, 'oldman', 'Look at the old man', 2.0),
        P(H.boy.pos, 'boy', 'Speak to the boy', 2.0), P(H.slatePos, 'slate', 'Read the slate', 1.6), P(H.ropePos, 'rope', 'Look at the rope', 1.8),
      ];
    }
    for (const it of this.hollowIts) if (!I.includes(it)) I.push(it);
    this.c3 = this.c3 || { phase: 'done', t: 0, restampT: 30 };
    // Rowan leaves the camp: he is at the cabin in the morning, at the edge of Hollow after that
    const R = this.rowan;
    R.root.visible = true; this.skis.visible = false; this.rowanGoal = null;
    I.splice(I.indexOf(this.rowanIt) >>> 0, I.includes(this.rowanIt) ? 1 : 0);
    if (this.flags.ch4road) { this.rowanPos.copy(this.roadPoint(NORTH_ROAD.length - 1)); this.c4 = { phase: this.flags.whisper ? 'done' : 'village', t: 0, wp: NORTH_ROAD.length - 1 }; }
    else {
      const c = this.ctx.settlement.cabin;
      this.rowanPos.copy(this.cabinToWorld(c.doorU + 1.4, c.D / 2 + 3.2)); this.rowanPos.y = terrainHeight(this.rowanPos.x, this.rowanPos.z);
      this.c4 = { phase: 'wait', t: 0, wp: 0 };
    }
    if (this.flags.whisper) { this.hollow.lampOn = 1; this.hollow.turnAll = 1; }
    this.stampRoad();
  }
  roadPoint(i) {
    const [x, z] = NORTH_ROAD[i], ox = i === NORTH_ROAD.length - 1 ? 3.6 : 1.2; // at the end he steps aside, off the road
    return new THREE.Vector3(x + ox, terrainHeight(x + ox, z), z);
  }
  // the old road: two cart ruts, half filled, so you can see where it runs
  stampRoad() {
    const deep = this.ctx.deep;
    for (let i = 1; i < NORTH_ROAD.length; i++) {
      const [ax, az] = NORTH_ROAD[i - 1], [bx, bz] = NORTH_ROAD[i];
      const L = Math.hypot(bx - ax, bz - az), fx = (bx - ax) / L, fz = (bz - az) / L;
      for (let d = 0; d < L; d += 3) {
        const x = ax + fx * (d + 1.5), z = az + fz * (d + 1.5);
        for (const sd of [-0.75, 0.75]) deep.stamp(x + fz * sd, z - fx * sd, fx, fz, 0.16, 1.6, 0.32, 2);
      }
    }
  }
  updateCh4(dt, state) {
    const C = this.c4, P = this.ctx.player;
    this.updateRowan(dt);
    if (state !== 'play') return;
    C.t += dt;
    const dR = Math.hypot(P.x - this.rowanPos.x, P.z - this.rowanPos.z);
    const say = (t, d = 6) => this.ctx.toast('Rowan: “' + t + '”', d);
    if (C.phase === 'wait') {
      if (dR < 6) { C.phase = 'walk'; C.wp = 1; say('Stay close. And keep that staff where you can reach it.'); this.rowanGoal = this.roadPoint(1); }
    } else if (C.phase === 'walk') {
      // he leads; if you fall behind he stops and waits for you
      if (dR > 13) { if (this.rowanGoal) { C.held = this.rowanGoal; this.rowanGoal = null; } }
      else if (!this.rowanGoal && C.held) { this.rowanGoal = C.held; C.held = null; }
      if (!this.rowanGoal && !C.held) {
        if (ROAD_LINES[C.wp]) say(ROAD_LINES[C.wp], 7.5);
        if (C.wp >= NORTH_ROAD.length - 1) {
          C.phase = 'village'; this.flags.ch4road = true; this.add('road');
          say('This is as far as I go. They look at me the way they look at the road. Find Anwen. She lives under the bell.', 8);
          this.setObjective('ch4b');
        } else { C.wp++; this.rowanGoal = this.roadPoint(C.wp); }
      }
    } else if (C.phase === 'village') {
      const H = this.hollow, dh = Math.hypot(P.x - LAYOUT.hollow.x, P.z - LAYOUT.hollow.z);
      if (dh < 22 && this.add('hollow')) { this.flags.hollow = true; if (this.objective !== 'ch4b') this.setObjective('ch4b'); }
      if (C.whisperIn > 0 && (C.whisperIn -= dt) <= 0) this.whisper();
    }
    if (C.lampT !== undefined) { C.lampT += dt; this.hollow.lampOn = Math.min(1, C.lampT / 1.5); this.hollow.turnAll = Math.min(1, C.lampT / 0.8); }
    // the tower lantern lights the square once it is lit
    this.ctx.combat.ambientLight = this.hollow.lampOn > 0 && Math.hypot(P.x - LAYOUT.hollow.x, P.z - LAYOUT.hollow.z) < 50
      ? { pos: this.hollow.towerLampPos, intensity: this.hollow.lampOn * 2.2, distance: 14 } : null;
  }
  // enough seen in Hollow: the lantern in the tower, every head turns, a whisper
  hollowProgress() {
    const f = this.flags;
    const seen = ['saw_woman', 'saw_oldman', 'saw_boy', 'slate', 'rope'].filter((k) => f[k]).length;
    if (seen >= 3 && !f.whisper && this.c4 && !this.c4.whisperIn) this.c4.whisperIn = 5.5;
  }
  whisper() {
    const C = this.c4; C.lampT = 0; C.phase = 'done';
    this.flags.whisper = true;
    this.add('whisper');
    this.ctx.audio.tinkle?.(0.25);
    this.ctx.toast('Every head in Hollow turns to the bell tower at once. Up there, a lantern. A whisper: “Cartographer. Up here. Quietly.”', 9);
    this.setObjective('ch5');
    this.ctx.audio.chapterChord?.();
    this.flags.ch4done = true;
    this.chapter = 5;
    this.endChapter = 4; this.endCardIn = 9;
    this.save();
  }

  // pencil marks on the map for what Elias has found
  mapMarks() {
    const f = this.flags, m = [];
    const c = this.ctx.settlement.cabin;
    if (f.sign) m.push({ x: -0.9, z: 4.2, label: 'my arrow, buried' });
    if (f.sled) m.push({ x: 6.8, z: -8.6, label: 'a child\'s sledge', dy: 8 });
    if (f.tracks) m.push({ kind: 'line', pts: f.camp || f.fought || f.pole ? SKI_ROUTE : SKI_ROUTE.slice(0, 10), label: 'R., on skis' });
    if (f.bell) { const p = this.cabinToWorld(c.doorU, c.D / 2 + 1.2); m.push({ x: p.x, z: p.z, kind: 'o', label: 'the bell', dy: 10 }); }
    if (this.entries.includes('izba')) m.push({ x: LAYOUT.house2.x, z: LAYOUT.house2.z, kind: 'o', label: 'a letter for Tomas' });
    if (this.entries.includes('shed')) m.push({ x: LAYOUT.shed.x, z: LAYOUT.shed.z, kind: 'o', label: 'R.\'s logbook', dy: -4 });
    if (f.wolfprints) m.push({ x: PRINTS_AT[0], z: PRINTS_AT[1], label: 'wolves crossed here' });
    if (f.pole) m.push({ x: POLE_AT[0], z: POLE_AT[1], label: 'his pole' });
    if (f.ch4road) m.push({ kind: 'line', pts: NORTH_ROAD, label: 'with Rowan, to Hollow' });
    if (f.slate) m.push({ x: this.hollow.slatePos.x, z: this.hollow.slatePos.z, label: 'the slate' });
    if (f.rope || f.whisper) m.push({ x: this.hollow.tower.x, z: this.hollow.tower.z, kind: 'o', label: f.whisper ? 'Anwen?' : 'the bell, silent' });
    if (f.camp || f.fought) m.push({ x: CAMP.x, z: CAMP.z, kind: 'o', label: f.ch3done ? 'Rowan\'s camp' : 'a hunter\'s camp' });
    return m;
  }

  // ---------------------------------------------------------------- world objects
  buildProps() {
    const { scene, T, physics, settlement } = this.ctx;
    const g = new THREE.Group(); g.name = 'story'; scene.add(g);
    this.hollow = new Hollow({ scene, T, physics });
    const L = (o) => new THREE.MeshLambertMaterial(o);
    const wood = L({ map: T.log, color: '#8a7462' });
    const plank = L({ map: T.planks, color: '#9c8670' });
    const snow = L({ color: '#e6edf4' });
    const red = L({ map: T.fabric, color: '#b0402c' });
    const iron = L({ color: '#4b4a4e' });
    const mesh = (geo, mat, parent, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

    // -- the waymark to Hollow, leaning, half buried, beside the path
    {
      const x = -0.9, z = 4.2, y = terrainHeight(x, z);
      const s = new THREE.Group(); s.position.set(x, y - 0.35, z); s.rotation.set(0.06, 0.5, -0.09); g.add(s);
      mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.3, 7), wood, s, 0, 1.15, 0);
      const board = (txt, yy, rot, dir) => {
        const c = document.createElement('canvas'); c.width = 64; c.height = 16;
        const x2 = c.getContext('2d'); x2.fillStyle = '#7d6550'; x2.fillRect(0, 0, 64, 16);
        x2.fillStyle = '#5c4838'; for (let i = 0; i < 6; i++) x2.fillRect(0, 2 + i * 2.5, 64, 1);
        x2.fillStyle = '#2a1f17'; x2.font = 'bold 10px monospace'; x2.textAlign = 'center'; x2.fillText(txt, 30, 12);
        const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace;
        const b = new THREE.Group(); b.position.y = yy; b.rotation.y = rot; s.add(b);
        const m = mesh(new THREE.BoxGeometry(0.95, 0.24, 0.05), [plank, plank, plank, plank, L({ map: t }), L({ map: t })], b, dir * 0.42, 0, 0);
        mesh(new THREE.ConeGeometry(0.17, 0.2, 4), plank, b, dir * 0.98, 0, 0).rotation.z = -dir * Math.PI / 2;
        mesh(new THREE.BoxGeometry(0.96, 0.07, 0.09), snow, b, dir * 0.42, 0.15, 0);
        return m;
      };
      board('HOLLOW', 1.75, 0, -1);
      board('EIRN', 1.42, 0.5, 1);
      mesh(new THREE.SphereGeometry(0.11, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), snow, s, 0, 2.3, 0);
      mesh(new THREE.SphereGeometry(0.6, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), snow, s, 0, 0.3, 0).scale.set(1, 0.45, 0.8);
      physics.addCircle(x, z, 0.14);
      settlement.interact.push({ id: 'story', key: 'sign', label: 'Brush the snow off the sign', pos: new THREE.Vector3(x, y + 1, z), radius: 1.7 });
    }

    // -- a child's sledge left by the path, a red mitten frozen to it
    {
      const x = 6.8, z = -8.6, y = terrainHeight(x, z);
      const s = new THREE.Group(); s.position.set(x, y - 0.12, z); s.rotation.set(0.05, -0.7, 0.12); g.add(s);
      for (const side of [-1, 1]) {
        mesh(new THREE.BoxGeometry(0.04, 0.05, 1.1), iron, s, side * 0.26, 0.02, 0);
        const tip = mesh(new THREE.TorusGeometry(0.1, 0.022, 5, 8, Math.PI * 0.8), iron, s, side * 0.26, 0.1, 0.55);
        tip.rotation.y = Math.PI / 2; tip.rotation.z = -Math.PI * 0.35;
        for (const zz of [-0.35, 0.05, 0.4]) mesh(new THREE.BoxGeometry(0.035, 0.18, 0.035), wood, s, side * 0.26, 0.11, zz);
      }
      for (let i = 0; i < 5; i++) mesh(new THREE.BoxGeometry(0.62, 0.025, 0.15), plank, s, 0, 0.21, -0.38 + i * 0.18).rotation.z = (i - 2) * 0.02;
      mesh(new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), snow, s, 0.05, 0.2, -0.15).scale.set(0.75, 0.32, 1.0);
      mesh(new THREE.SphereGeometry(0.7, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), snow, s, -0.35, -0.05, 0).scale.set(0.6, 0.4, 1.2);
      const mit = new THREE.Group(); mit.position.set(0.17, 0.27, 0.32); mit.rotation.set(0.1, 0.6, 1.4); s.add(mit);
      mesh(new THREE.SphereGeometry(0.06, 8, 6), red, mit, 0, 0, 0).scale.set(1, 1.35, 0.55);
      mesh(new THREE.SphereGeometry(0.03, 6, 5), red, mit, 0.05, 0.02, 0).scale.set(1, 1.4, 0.8);
      mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.05, 8), snow, mit, 0, -0.09, 0).scale.set(1, 1, 0.6);
      physics.addCircle(x, z, 0.45);
      settlement.interact.push({ id: 'story', key: 'sled', label: 'Look at the sledge', pos: new THREE.Vector3(x, y + 1, z), radius: 1.8 });
    }

    // -- chapter III: a ski pole left standing by the trail, red wool on the grip
    {
      const [x, z] = POLE_AT, y = terrainHeight(x, z);
      const p = new THREE.Group(); p.position.set(x, y - 0.25, z); p.rotation.set(0.12, 0.4, -0.16); g.add(p);
      mesh(new THREE.CylinderGeometry(0.012, 0.014, 1.35, 6), wood, p, 0, 0.68, 0);
      mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 6), iron, p, 0, 1.26, 0);
      const strip = mesh(new THREE.BoxGeometry(0.035, 0.32, 0.006), red, p, 0.03, 1.08, 0.0); strip.rotation.z = 0.25;
      mesh(new THREE.TorusGeometry(0.03, 0.006, 4, 8), red, p, 0, 1.2, 0).rotation.x = Math.PI / 2;
      mesh(new THREE.SphereGeometry(0.25, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), snow, p, 0, 0.18, 0).scale.set(1, 0.35, 1);
      physics.addCircle(x, z, 0.08);
      this.poleIt = { id: 'story', key: 'pole', label: 'Look at the pole', pos: new THREE.Vector3(x, y + 1, z), radius: 1.8 };
      const [wx, wz] = PRINTS_AT;
      this.printsIt = { id: 'story', key: 'wolfprints', label: 'Look at the prints', pos: new THREE.Vector3(wx, terrainHeight(wx, wz) + 1, wz), radius: 2.4 };
    }

    // -- chapter III: Rowan's camp in the hollow: a lean-to of spruce boughs, a fire ring, a drying rack
    {
      const cx = CAMP.x, cz = CAMP.z, cy = terrainHeight(cx, cz);
      const camp = new THREE.Group(); camp.position.set(cx, cy, cz); camp.rotation.y = 0.5; g.add(camp);
      const bough = L({ color: '#2d3b32' }), bark = L({ map: T.log, color: '#6e5d4e' });
      const stone = L({ color: '#6b6e73' });
      const at = (lx, lz) => new THREE.Vector3(lx, 0, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), camp.rotation.y).add(camp.position);
      // lean-to: two forked uprights, a ridge pole, bough-covered slope down to the back
      for (const sx of [-1.3, 1.3]) {
        mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.7, 6), bark, camp, sx, 0.75, -2.0).rotation.z = sx * 0.04;
        const q = at(sx, -2.0); physics.addCircle(q.x, q.z, 0.12);
      }
      mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.0, 6), bark, camp, 0, 1.55, -2.0).rotation.z = Math.PI / 2;
      const roof = new THREE.Group(); roof.position.set(0, 1.55, -2.0); roof.rotation.x = -1.0; camp.add(roof);
      for (let i = 0; i < 9; i++) {
        const b = mesh(new THREE.BoxGeometry(0.5, 0.06, 1.95), bough, roof, -1.25 + i * 0.31, 0, -0.95);
        b.rotation.z = (i % 2 ? 0.1 : -0.08); b.rotation.y = (i % 3 - 1) * 0.06;
      }
      mesh(new THREE.BoxGeometry(2.9, 0.08, 1.9), snow, roof, 0, 0.07, -0.95);
      for (const sx of [-1.45, 1.45]) {
        const side = mesh(new THREE.BoxGeometry(0.08, 1.1, 1.3), bough, camp, sx, 0.55, -2.65); side.rotation.x = 0.55;
      }
      const bed = mesh(new THREE.BoxGeometry(2.4, 0.12, 1.0), bough, camp, 0, 0.06, -2.55);
      bed.receiveShadow = true;
      { const q = at(0, -2.75); physics.addBox?.(q.x, q.z, 1.4, 0.7, camp.rotation.y); }
      // fire ring: stones, charred logs, embers that glow
      this.emberMat = L({ color: '#3a1d10', emissive: '#ff6a1c', emissiveIntensity: 1 });
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * Math.PI * 2;
        mesh(new THREE.DodecahedronGeometry(0.13 + (i % 3) * 0.03, 0), stone, camp, Math.cos(a) * 0.55, 0.06, 0.6 + Math.sin(a) * 0.55).rotation.set(i, i * 2, 0);
      }
      for (let i = 0; i < 4; i++) {
        const lg = mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.7, 6), L({ color: '#1e1610' }), camp, 0, 0.1, 0.6);
        lg.rotation.set(Math.PI / 2 - 0.25, i * 0.8, 0);
      }
      mesh(new THREE.SphereGeometry(0.28, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), this.emberMat, camp, 0, 0.0, 0.6).scale.set(1, 0.35, 1);
      this.firePos = at(0, 0.6).setY(cy + 0.6);
      { const q = at(0, 0.6); physics.addCircle(q.x, q.z, 0.75); }
      // drying rack with a hide
      for (const sx of [-0.6, 0.6]) mesh(new THREE.CylinderGeometry(0.035, 0.04, 1.6, 5), bark, camp, 2.6 + sx, 0.75, 0.4);
      mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.4, 5), bark, camp, 2.6, 1.5, 0.4).rotation.z = Math.PI / 2;
      mesh(new THREE.BoxGeometry(1.0, 0.9, 0.03), L({ color: '#8f7a62' }), camp, 2.6, 1.02, 0.42).rotation.x = 0.05;
      { const q = at(2.6, 0.4); physics.addCircle(q.x, q.z, 0.45); }
      // chopping block and a few split logs
      mesh(new THREE.CylinderGeometry(0.25, 0.27, 0.45, 8), bark, camp, -2.4, 0.2, 0.9);
      for (let i = 0; i < 5; i++) mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.6, 5), bark, camp, -2.0 - (i % 3) * 0.16, 0.08 + Math.floor(i / 3) * 0.13, -0.6).rotation.z = Math.PI / 2;
      { const q = at(-2.4, 0.9); physics.addCircle(q.x, q.z, 0.3); }
      // his skis, stuck upright in the snow once he is back
      const skis = new THREE.Group(); camp.add(skis); skis.position.set(1.7, 0, -1.2); skis.visible = false; this.skis = skis;
      for (const sx of [-0.09, 0.09]) { const k = mesh(new THREE.BoxGeometry(0.08, 2.0, 0.025), bark, skis, sx, 0.85, 0); k.rotation.z = sx * 0.3; }
      this.campIt = { id: 'story', key: 'camp', label: 'Warm your hands at the embers', pos: at(0, 0.6).setY(cy + 1), radius: 1.9 };
      // where Rowan stands by the fire, and the man himself
      this.rowanSpot = at(-1.1, 1.5); this.rowanSpot.y = terrainHeight(this.rowanSpot.x, this.rowanSpot.z);
      this.rowan = new Traveler(T, { stranger: true });
      this.rowan.root.visible = false; scene.add(this.rowan.root);
      this.rowanPos = this.rowanSpot.clone(); this.rowanH = 0; this.tmpV = new THREE.Vector3();
      this.rowanArgs = { speed: 0, grounded: true, vy: 0, turnRate: 0, gust: 0, time: 0, landVy: 0, wind: { x: 0, z: 0 }, struggle: 0, cold: 0, snow: 0.3 };
      this.rowanIt = { id: 'story', key: 'rowan', label: 'Talk to the hunter', pos: this.rowanSpot.clone().setY(this.rowanSpot.y + 1), radius: 2.4 };
    }

    // -- inside the cabin: a loose board by the hearth, and what is under it
    {
      const c = settlement.cabin;
      const cg = new THREE.Group();
      c.root.matrixWorld.decompose(cg.position, cg.quaternion, cg.scale);
      g.add(cg);
      this.boardLocal = new THREE.Vector3(c.fireX + 1.75, 0, c.fireZ + 1.15);
      const bx = this.boardLocal.x, bz = this.boardLocal.z, FL = c.FL;
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.17), L({ color: '#0b0806' }));
      hole.rotation.x = -Math.PI / 2; hole.position.set(bx, FL + 0.004, bz); cg.add(hole);
      // hinge along the board's left long edge; it levers up to the side
      const pivot = new THREE.Group(); pivot.position.set(bx, FL + 0.008, bz + 0.085); cg.add(pivot);
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.026, 0.17), L({ map: T.planks, color: '#7c6552', emissive: '#1c120a' }));
      board.position.set(0, 0.008, -0.085); board.rotation.z = 0.012; board.castShadow = board.receiveShadow = true; pivot.add(board);
      this.boardPivot = pivot;
      const tin = new THREE.Group(); tin.position.set(bx + 0.05, FL - 0.02, bz); tin.rotation.y = 0.15; cg.add(tin);
      mesh(new THREE.BoxGeometry(0.2, 0.07, 0.12), iron, tin, 0, 0, 0);
      mesh(new THREE.BoxGeometry(0.22, 0.012, 0.135), L({ color: '#5e5a4f' }), tin, 0, 0.04, 0);
      mesh(new THREE.BoxGeometry(0.05, 0.072, 0.125), L({ map: T.fabric, color: '#6a6248' }), tin, 0.05, 0.002, 0);
      this.tin = tin; tin.visible = false;
      this.boardIt = { id: 'story', key: 'board', label: 'Pry up the loose board', pos: this.cabinToWorld(bx, bz, 1.0), radius: 1.2 };
      // the little bell on the step, only there on the night of the knocking
      const bell = new THREE.Group(); const bp = this.cabinToWorld(c.doorU + 0.2, c.D / 2 + 0.75, 0.05);
      bell.position.copy(bp); g.add(bell);
      const brass = L({ color: '#c9a24a', emissive: '#2a1a05' });
      mesh(new THREE.SphereGeometry(0.035, 10, 8), brass, bell, 0, 0.03, 0);
      mesh(new THREE.TorusGeometry(0.012, 0.004, 5, 8), brass, bell, 0, 0.068, 0);
      const thread = mesh(new THREE.TorusGeometry(0.07, 0.004, 4, 14), red, bell, 0.05, 0.004, 0.02); thread.rotation.x = Math.PI / 2;
      bell.visible = false; this.bellMesh = bell;
      this.bellIt = { id: 'story', key: 'bell', label: 'Pick up what is on the step', pos: this.cabinToWorld(c.doorU + 0.2, c.D / 2 + 0.75, 1.0), radius: 1.4 };
    }
  }
}
