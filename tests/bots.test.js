'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const PA = require('../tools/node-env.js');

const classic = PA.rulesets.get('classic');
const get = (id) => PA.getBot(id);
const make = (id, rules) => ({ name: get(id).name, bot: PA.makeBot(get(id).factory, rules || classic) });
const play = (a, b, opts) => PA.engine.playMatch(Object.assign({ a, b, rules: classic, seed: 'bots', shootouts: 101 }, opts));

// ------------------------------------------------------------------ the catalogue
test('every registered bot has complete, unique catalogue data', () => {
  assert.ok(PA.bots.length >= 12);
  const ids = new Set();
  for (const b of PA.bots) {
    assert.match(b.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, b.id + ' id must be kebab-case');
    assert.ok(!ids.has(b.id), 'duplicate id ' + b.id);
    ids.add(b.id);
    assert.ok(b.name && b.name.length <= 28, b.id + ' name');
    assert.ok(b.author, b.id + ' author');
    assert.ok(b.emoji, b.id + ' emoji');
    assert.ok(b.level >= 1 && b.level <= 5, b.id + ' level');
    assert.ok(b.blurb.en && b.blurb.tr, b.id + ' needs an English and a Turkish blurb');
    assert.ok(b.blurb.en.length <= 140 && b.blurb.tr.length <= 160, b.id + ' blurb too long');
    assert.equal(typeof b.factory, 'function');
    assert.ok(b.source.startsWith('function'), b.id + ': create must be a function expression');
  }
});

test('registerBot refuses duplicates and bad input', () => {
  assert.throws(() => PA.registerBot({ id: 'lefty' }, () => ({})), /duplicate/);
  assert.throws(() => PA.registerBot({}, () => ({})), /id/);
  assert.throws(() => PA.registerBot({ id: 'zzz' }, 'nope'), /create/);
});

// ------------------------------------------------------------------ contract
test('bots are self-contained: their source text runs in an empty world', () => {
  for (const b of PA.bots) {
    // a fresh context has no PA, no require, nothing: the source must still work
    const factory = vm.runInNewContext('(' + b.source + ')', {}, { timeout: 1000 });
    const bot = factory(PA.makeEnv(classic));
    assert.equal(typeof bot, 'object', b.id);
    assert.ok(typeof bot.kick === 'function' || typeof bot.dive === 'function', b.id);
  }
});

test('every bot plays legal moves under every ruleset, quickly', () => {
  for (const b of PA.bots) {
    for (const id of PA.rulesets.ids()) {
      const rules = PA.rulesets.get(id);
      const r = PA.engine.playMatch({
        a: { name: b.name, bot: PA.makeBot(b.factory, rules) },
        b: { name: 'Coin', bot: PA.makeBot(get('coin-flip').factory, rules) },
        rules, seed: 'legal:' + b.id, shootouts: 41
      });
      assert.equal(r.faults[0], 0, b.id + ' / ' + id + ' ' + JSON.stringify(r.faultNotes[0]));
      assert.ok(r.avgCallMs[0] < 1, b.id + ' average call ' + r.avgCallMs[0] + ' ms');
      assert.equal(r.slowCalls[0], 0, b.id);
    }
  }
});

test('long matches stay fast (no quadratic slowdown)', () => {
  for (const b of PA.bots) {
    const t0 = Date.now();
    const r = play(make(b.id), make('mind-reader'), { shootouts: 401, seed: 'long' });
    const ms = Date.now() - t0;
    assert.ok(ms < 4000, b.id + ' took ' + ms + ' ms for 401 shootouts');
    assert.equal(r.faults[0], 0, b.id);
  }
});

test('bots are deterministic: same seed, same match', () => {
  for (const b of PA.bots) {
    const run = () => {
      const r = play(make(b.id), make('statistician'), { seed: 'det', shootouts: 31, log: true });
      delete r.avgCallMs;
      return r;
    };
    assert.deepEqual(run(), run(), b.id);
  }
});

// ------------------------------------------------------------------ behaviour
test('simple bots do what their descriptions say', () => {
  const lefty = play(make('lefty'), make('coin-flip'), { shootouts: 21, log: true });
  lefty.log.forEach((rec) => {
    if (rec.kicker === 0) assert.equal(rec.kick, 0);
    else assert.equal(rec.dive, 3);
  });
  const metro = play(make('metronome'), make('coin-flip'), { shootouts: 21, log: true });
  const myKicks = metro.log.filter((r) => r.kicker === 0).map((r) => r.kick);
  myKicks.forEach((z, i) => assert.equal(z, i % 6));
  const sniper = play(make('sniper'), make('coin-flip'), { shootouts: 41, log: true });
  sniper.log.forEach((rec) => {
    if (rec.kicker === 0) assert.ok(rec.kick === 0 || rec.kick === 2);
    else assert.ok([0, 2, 3, 5].includes(rec.dive));
  });
  const gambler = play(make('gambler'), make('coin-flip'), { shootouts: 41, log: true });
  const gk = gambler.log.filter((r) => r.kicker === 0).map((r) => r.kick);
  for (let i = 2; i < gk.length; i++) assert.ok(gk[i] !== gk[i - 1] && gk[i] !== gk[i - 2], 'gambler repeated a recent zone');
  const copy = play(make('copycat'), make('lefty'), { shootouts: 21, log: true });
  const ck = copy.log.filter((r) => r.kicker === 0).map((r) => r.kick);
  ck.slice(1).forEach((z) => assert.equal(z, 3)); // copies Lefty's dive (3) from its second kick on
});

test('Streaky repeats what worked and changes what did not', () => {
  const r = play(make('streaky'), make('coin-flip'), { shootouts: 60, log: true, seed: 'streak' });
  const mine = r.log.filter((x) => x.kicker === 0);
  for (let i = 1; i < mine.length; i++) {
    if (mine[i - 1].result === 'goal') assert.equal(mine[i].kick, mine[i - 1].kick);
    else assert.notEqual(mine[i].kick, mine[i - 1].kick);
  }
});

test('learners crush predictable opponents', () => {
  const expectations = [
    ['statistician', 'lefty', 0.95], ['statistician', 'sniper', 0.7],
    ['pattern-spotter', 'metronome', 0.95], ['pattern-spotter', 'lefty', 0.95],
    ['mind-reader', 'lefty', 0.9], ['mind-reader', 'metronome', 0.9], ['mind-reader', 'gambler', 0.58], ['mind-reader', 'copycat', 0.85],
    ['pattern-spotter', 'gambler', 0.62],
    ['regret', 'lefty', 0.85], ['regret', 'metronome', 0.6]
  ];
  for (const [hero, victim, minShare] of expectations) {
    const r = play(make(hero), make(victim), { shootouts: 201, seed: 'crush' });
    const share = r.wins[0] / 201;
    assert.ok(share >= minShare, hero + ' vs ' + victim + ' only won ' + share.toFixed(2) + ' (needed ' + minShare + ')');
  }
});

test('Equilibrium cannot be exploited by anybody, and exploits nobody (classic rules)', () => {
  const value = PA.equilibrium(classic).value;
  // standard error of a goal rate over ~n kicks is below 0.007; allow four of them
  for (const b of PA.bots) {
    if (b.id === 'equilibrium') continue;
    const r = play(make('equilibrium'), make(b.id), { shootouts: 601, seed: 'eq:' + b.id });
    const scored = r.goals[0] / r.kicks[0];
    const conceded = r.goals[1] / r.kicks[1];
    assert.ok(scored > value - 0.03, 'Equilibrium scored only ' + scored.toFixed(3) + ' against ' + b.id);
    assert.ok(conceded < value + 0.03, 'Equilibrium conceded ' + conceded.toFixed(3) + ' against ' + b.id);
  }
});

test('Equilibrium against itself is a coin flip', () => {
  const r = play(make('equilibrium'), make('equilibrium'), { shootouts: 2001, seed: 'mirror' });
  assert.ok(Math.abs(r.wins[0] / 2001 - 0.5) < 0.04);
});

test('Mind Reader plays safe: it is not exploited by an unpredictable opponent', () => {
  const value = PA.equilibrium(classic).value;
  const r = play(make('mind-reader'), make('equilibrium'), { shootouts: 601, seed: 'safe' });
  const scored = r.goals[0] / r.kicks[0];
  const conceded = r.goals[1] / r.kicks[1];
  assert.ok(scored > value - 0.04, 'scored ' + scored);
  assert.ok(conceded < value + 0.04, 'conceded ' + conceded);
});

test('Regret Learner in self-play converges to the equilibrium mix', () => {
  // Regret matching has a known guarantee: when both sides learn this way, how often
  // each zone is chosen approaches the equilibrium. (Against a fixed equilibrium
  // opponent every choice is equally good, so there is nothing to converge to.)
  const r = play(make('regret'), make('regret'), { shootouts: 3001, seed: 'selfplay', log: true });
  const eq = PA.equilibrium(classic);
  const kicks = r.log.filter((x) => x.kicker === 0).map((x) => x.kick);
  const dives = r.log.filter((x) => x.kicker === 1).map((x) => x.dive);
  const tv = (seq, target) => {
    const h = PA.stats.histogram(seq);
    let d = 0;
    for (let z = 0; z < 6; z++) d += Math.abs(h[z] / seq.length - target[z]);
    return d / 2;
  };
  assert.ok(tv(kicks, eq.kick) < 0.1, 'kicks: total variation distance ' + tv(kicks, eq.kick).toFixed(3));
  assert.ok(tv(dives, eq.dive) < 0.1, 'dives: total variation distance ' + tv(dives, eq.dive).toFixed(3));
});

// ------------------------------------------------------------------ the other rulesets
test('with the rookie keeper everybody scores more', () => {
  const rookie = PA.rulesets.get('rookie');
  const a = { name: 'a', bot: PA.makeBot(get('coin-flip').factory, rookie) };
  const b = { name: 'b', bot: PA.makeBot(get('coin-flip').factory, rookie) };
  const r = PA.engine.playMatch({ a, b, rules: rookie, seed: 'rookie', shootouts: 301 });
  const rate = (r.goals[0] + r.goals[1]) / (r.kicks[0] + r.kicks[1]);
  assert.ok(rate > 0.76, 'rate ' + rate);
});
