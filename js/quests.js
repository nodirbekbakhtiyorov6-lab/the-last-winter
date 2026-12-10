// Quests as state, not as scripts: each quest is a set of named stages, and things that
// happen in the world (events) move it from one stage to the next. A stage can write a
// line in Elias's journal and set what he is thinking about. What happened, and what came
// of it (the outcome), is kept in the save, so later quests and the world can react to it.
//
// The chapters of the main story (story.js) stay as they are; this is for everything the
// world itself does. The first quest built on it is the pack's.
export const QUESTS = {
  pack: {
    title: 'The Pale Wolves',
    kind: 'creature',
    // every stage: the journal entry it writes, and what the quest says now
    stages: {
      heard: {
        objective: 'Wolves howling in the north. Rowan said they came down off the pass, and they don\'t come down for nothing.',
        entry: 'Howling out of the north, more than one voice, a long way off. They sing together and then stop together, like a choir that knows where the bar ends.',
      },
      shadowed: {
        objective: 'The pale wolves keep pace with me in the trees. Keep the light ready; keep away from them, or stand your ground.',
        entry: 'Grey shapes between the trees, never nearer than a stone\'s throw. When I stopped they stopped. When I turned my back they came on. They had found my trail and followed it, as patient as men.',
      },
      tested: {
        objective: 'They came at me the way they did at the camp: one at a time. Why?',
        entry: 'They came in one at a time, the way they did at Rowan\'s camp, a growl before every spring. A pack that wants to eat does not take turns. They were testing what I would do.',
      },
      driven: {
        objective: 'Hurt, they ran north toward the mountains, in single file. Their den must be up there.',
        entry: 'I hurt two of them and the rest broke off. They did not scatter. They went north in single file toward the mountains, as if they had somewhere to be.',
        outcome: 'fought',
      },
      spared: {
        objective: 'They had me down in the snow and let me go. They want something from me, and it is not my throat.',
        entry: 'I went down in the snow with them all round me. I felt breath on my neck. Then nothing: they were gone, and their prints went north.',
        outcome: 'spared',
      },
      den: {
        objective: 'Wolfden Cave. They guard the mouth and do not come out to fight. What is inside?',
        entry: 'Wolfden Cave, under the mountain. The snow in front of it is trodden flat. There are bones but no blood. They stood in the mouth and watched me and did not come out. They are not guarding a larder. They are guarding a door.',
        outcome: 'den',
      },
    },
    // which event moves the quest where (stage reached only if its rule allows)
    on: {
      'pack.howl': () => 'heard',
      'pack.stalk': () => 'shadowed',
      'pack.fight': () => 'tested',
      'pack.retreat': () => 'driven',
      'pack.spared': () => 'spared',
      'pack.den': () => 'den',
    },
    // stages only move forward through this order; a later one can skip earlier ones
    order: ['heard', 'shadowed', 'tested', 'driven', 'spared', 'den'],
  },
};

export class Quests {
  constructor({ saveGame, journal, toast, chord }) {
    this.save = saveGame; this.journal = journal; this.toast = toast; this.chord = chord;
    this.state = saveGame.data.quests || {};
    this.listeners = new Map();
  }
  // something happened in the world: every quest that cares moves on
  emit(evt, data) {
    for (const [id, Q] of Object.entries(QUESTS)) {
      const rule = Q.on[evt];
      if (!rule) continue;
      const to = rule(data, this.state[id]);
      if (to) this.advance(id, to);
    }
    for (const fn of this.listeners.get(evt) || []) fn(data);
  }
  on(evt, fn) { if (!this.listeners.has(evt)) this.listeners.set(evt, []); this.listeners.get(evt).push(fn); }
  stage(id) { return this.state[id]?.stage || null; }
  reached(id, stage) { return !!this.state[id]?.seen?.includes(stage); }
  advance(id, stage) {
    const Q = QUESTS[id], S = this.state[id] || (this.state[id] = { stage: null, seen: [], outcomes: [] });
    if (S.seen.includes(stage)) return false;
    const order = Q.order, cur = order.indexOf(S.stage), nxt = order.indexOf(stage);
    // stages that are endings of a kind (an outcome) can come in any order; the rest only move forward
    if (!Q.stages[stage].outcome && nxt < cur) return false;
    S.seen.push(stage);
    if (nxt > cur || Q.stages[stage].outcome) S.stage = stage;
    if (Q.stages[stage].outcome && !S.outcomes.includes(Q.stages[stage].outcome)) S.outcomes.push(Q.stages[stage].outcome);
    S.t = Date.now();
    this.journal?.(id, stage);
    this.save.setQuests(this.state);
    return true;
  }
  // the quests part of the journal
  journalHTML() {
    const rows = Object.entries(this.state).filter(([id]) => QUESTS[id]).map(([id, S]) => {
      const Q = QUESTS[id], st = Q.stages[S.stage];
      const entries = S.seen.slice().reverse().map((k) => `<p>${Q.stages[k].entry}</p>`).join('');
      return `<div class="e q"><h4>${Q.title}</h4><p class="qobj">${st ? st.objective : ''}</p>${entries}</div>`;
    });
    return rows.join('');
  }
}
