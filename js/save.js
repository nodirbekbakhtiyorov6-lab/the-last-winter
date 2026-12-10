// The save, version 2: one record for everything that should survive closing the tab.
//   story   - chapter, flags, journal, objective (what version 1 held; story.js owns it)
//   player  - where you were standing at the last safe moment, and which way you faced
//   clock   - the hour then
//   quests  - the stage of every quest and what came of it (quests.js)
//   pack    - where the wolves are and how hurt they are (pack.js)
// A version 1 save is carried over the first time the game loads: the story comes across
// whole, and you wake in the cabin as before (version 1 never knew where you stood).
const KEY = 'thelastwinter.save.v2', V1 = 'thelastwinter.save.v1';

function readJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }

export class SaveGame {
  constructor() {
    this.data = this.load();
  }
  load() {
    const d = readJSON(KEY);
    if (d && d.v === 2) return d;
    const v1 = readJSON(V1);
    if (v1 && v1.v === 1) {
      const { v, ...story } = v1;
      const m = { v: 2, story, player: null, clock: null, quests: {}, pack: null, migratedFrom: 1, at: Date.now() };
      this.write(m);
      return m;
    }
    return { v: 2, story: null, player: null, clock: null, quests: {}, pack: null, at: 0 };
  }
  write(d = this.data) {
    d.at = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* private mode: play on without saving */ }
  }
  setStory(s) { this.data.story = s; this.write(); }
  setQuests(q) { this.data.quests = q; this.write(); }
  // a safe moment: on your feet, nothing hunting you, not out on the ice
  checkpoint({ player, clock, pack }) {
    this.data.player = player; this.data.clock = clock; this.data.pack = pack;
    this.write();
  }
  clear() {
    try { localStorage.removeItem(KEY); localStorage.removeItem(V1); } catch (e) { /* ignore */ }
    this.data = { v: 2, story: null, player: null, clock: null, quests: {}, pack: null, at: 0 };
  }
}
