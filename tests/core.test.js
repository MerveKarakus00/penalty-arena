'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const PA = require('../tools/node-env.js');

const classic = PA.rulesets.get('classic');

// ------------------------------------------------------------------ zones and rules
test('toZone accepts indexes and names, rejects everything else', () => {
  assert.equal(PA.toZone(0), 0);
  assert.equal(PA.toZone(5), 5);
  assert.equal(PA.toZone('tl'), 0);
  assert.equal(PA.toZone(' BR '), 5);
  for (const bad of [-1, 6, 1.5, NaN, null, undefined, {}, [], 'center', '', true]) {
    assert.equal(PA.toZone(bad), -1, String(bad));
  }
});

test('makeRules validates shape and range, derives the goal matrix and freezes it', () => {
  const miss = [0.1, 0.1, 0.1, 0.1, 0.1, 0.1];
  const save = Array.from({ length: 6 }, () => [0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  const r = PA.makeRules({ id: 't', miss, save });
  assert.ok(Math.abs(r.goal[2][3] - 0.9 * 0.5) < 1e-12);
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.goal[0]));
  assert.throws(() => PA.makeRules({ miss: [0, 0], save }), /miss/);
  assert.throws(() => PA.makeRules({ miss, save: save.slice(1) }), /6x6/);
  assert.throws(() => PA.makeRules({ miss: [0, 0, 0, 0, 0, 1.5], save }), /between 0 and 1/);
  assert.throws(() => PA.makeRules({ miss, save: save.map((r, i) => (i === 3 ? r.slice(1) : r)) }), /6 numbers/);
});

// ------------------------------------------------------------------ random numbers
test('the generator is reproducible and seed sensitive', () => {
  const a = PA.makeRng('x'), b = PA.makeRng('x'), c = PA.makeRng('y');
  const sa = Array.from({ length: 20 }, () => a.next());
  const sb = Array.from({ length: 20 }, () => b.next());
  const sc = Array.from({ length: 20 }, () => c.next());
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
  assert.ok(sa.every((v) => v >= 0 && v < 1));
});

test('int() is uniform and weighted() follows the weights', () => {
  const r = PA.makeRng('stats');
  const counts = [0, 0, 0, 0, 0, 0];
  const n = 60000;
  for (let i = 0; i < n; i++) counts[r.int(6)]++;
  counts.forEach((c) => assert.ok(Math.abs(c / n - 1 / 6) < 0.01, 'int ' + c));
  const w = [0, 1, 3, 0, 6, 0];
  const wc = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < n; i++) wc[r.weighted(w)]++;
  assert.equal(wc[0] + wc[3] + wc[5], 0);
  assert.ok(Math.abs(wc[4] / n - 0.6) < 0.01);
  assert.ok(Math.abs(wc[2] / n - 0.3) < 0.01);
  // degenerate weights fall back to uniform instead of crashing
  for (const bad of [[0, 0, 0], [NaN, NaN], [-1, -2]]) {
    const idx = r.weighted(bad);
    assert.ok(Number.isInteger(idx) && idx >= 0 && idx < bad.length);
  }
});

// ------------------------------------------------------------------ solver
function checkEquilibrium(A, sol, tol) {
  const m = A.length, n = A[0].length;
  assert.ok(Math.abs(sol.row.reduce((a, b) => a + b, 0) - 1) < 1e-9, 'row sums to 1');
  assert.ok(Math.abs(sol.col.reduce((a, b) => a + b, 0) - 1) < 1e-9, 'col sums to 1');
  assert.ok(sol.row.every((v) => v >= 0) && sol.col.every((v) => v >= 0));
  // the row player guarantees at least the value against every column ...
  for (let j = 0; j < n; j++) {
    let s = 0;
    for (let i = 0; i < m; i++) s += sol.row[i] * A[i][j];
    assert.ok(s >= sol.value - tol, 'row strategy fails against column ' + j);
  }
  // ... and the column player concedes at most the value against every row
  for (let i = 0; i < m; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += A[i][j] * sol.col[j];
    assert.ok(s <= sol.value + tol, 'column strategy fails against row ' + i);
  }
}

test('solver: textbook games', () => {
  let s = PA.solveZeroSum([[1, -1], [-1, 1]]);
  assert.ok(Math.abs(s.value) < 1e-12);
  assert.deepEqual(s.row.map((v) => +v.toFixed(9)), [0.5, 0.5]);
  s = PA.solveZeroSum([[0, -1, 1], [1, 0, -1], [-1, 1, 0]]); // rock paper scissors
  assert.ok(Math.abs(s.value) < 1e-12);
  s.row.forEach((v) => assert.ok(Math.abs(v - 1 / 3) < 1e-9));
  s = PA.solveZeroSum([[3, 1], [4, 2]]); // saddle point: row 2, column 2, value 2
  assert.ok(Math.abs(s.value - 2) < 1e-12);
  assert.deepEqual(s.row.map((v) => +v.toFixed(9)), [0, 1]);
  assert.deepEqual(s.col.map((v) => +v.toFixed(9)), [0, 1]);
  const A = [[2, -1, 0], [-1, 1, 3]]; // non-square
  checkEquilibrium(A, PA.solveZeroSum(A), 1e-9);
});

test('solver: random games satisfy the minimax conditions', () => {
  const r = PA.makeRng('random games');
  for (let t = 0; t < 200; t++) {
    const m = 2 + r.int(5), n = 2 + r.int(5);
    const A = Array.from({ length: m }, () => Array.from({ length: n }, () => Math.round((r.next() * 2 - 1) * 10) / 10));
    checkEquilibrium(A, PA.solveZeroSum(A), 1e-8);
  }
});

test('solver: every ruleset has a valid equilibrium', () => {
  for (const id of PA.rulesets.ids()) {
    const rules = PA.rulesets.get(id);
    const sol = PA.solveZeroSum(rules.goal);
    checkEquilibrium(rules.goal, sol, 1e-9);
    assert.ok(sol.value > 0.6 && sol.value < 0.9, id + ' value ' + sol.value);
  }
});

test('classic equilibrium is fully mixed and mirror symmetric', () => {
  const e = PA.equilibrium(classic);
  assert.ok(e.kick.every((v) => v > 0.05) && e.dive.every((v) => v > 0.05));
  assert.ok(Math.abs(e.kick[0] - e.kick[2]) < 1e-9 && Math.abs(e.kick[3] - e.kick[5]) < 1e-9);
  assert.ok(Math.abs(e.dive[0] - e.dive[2]) < 1e-9 && Math.abs(e.dive[3] - e.dive[5]) < 1e-9);
  // fully mixed: every pure strategy of the opponent gives exactly the value
  for (let d = 0; d < 6; d++) {
    let s = 0;
    for (let k = 0; k < 6; k++) s += e.kick[k] * classic.goal[k][d];
    assert.ok(Math.abs(s - e.value) < 1e-9);
  }
});

// ------------------------------------------------------------------ shootout rules
test('shootoutWinner: early finish, sudden death and the equal-kicks rule', () => {
  const W = PA.engine.shootoutWinner;
  const cases = [
    [[0, 0], [0, 0], -1],
    [[3, 0], [3, 3], 0],      // 3-0 after three each: two kicks left cannot save B
    [[2, 0], [3, 3], -1],
    [[0, 3], [3, 3], 1],
    [[3, 3], [5, 5], -1],     // level after five each: sudden death
    [[4, 3], [5, 5], 0],
    [[3, 4], [5, 5], 1],
    [[4, 3], [6, 5], -1],     // sudden death: B must kick before it can be decided
    [[5, 5], [6, 6], -1],
    [[5, 4], [6, 6], 0],
    [[4, 5], [6, 6], 1],
    [[4, 3], [5, 4], -1],     // A done, B has one left and can level
    [[4, 2], [5, 4], 0],      // B cannot catch up any more
    [[3, 4], [4, 4], -1],
    [[2, 4], [4, 4], 1],
    [[3, 4], [5, 4], 1]       // A has no kicks left and trails
  ];
  for (const [g, k, expected] of cases) {
    assert.equal(W(g, k), expected, 'goals ' + g + ' kicks ' + k);
  }
});

function humanPlayers(seed, rules) {
  return [
    PA.engine.createPlayer({ human: true, name: 'A' }, 0, seed, rules),
    PA.engine.createPlayer({ human: true, name: 'B' }, 1, seed, rules)
  ];
}

test('shootouts always end correctly (property test over 3000 random shootouts)', () => {
  const r = PA.makeRng('props');
  for (let t = 0; t < 3000; t++) {
    const players = humanPlayers('p' + t, classic);
    const sh = PA.engine.createShootout({
      players, rules: classic, rngOutcome: PA.makeRng('o' + t), faultRng: PA.makeRng('f' + t),
      index: 1, total: 1, firstKicker: t % 2, opts: {}
    });
    let steps = 0;
    while (!sh.done) {
      const before = PA.engine.shootoutWinner(sh.goals, sh.kicks);
      assert.equal(before, -1, 'a decided shootout must not continue');
      const rec = sh.step({ kick: r.int(6), dive: r.int(6) });
      steps++;
      assert.ok(steps <= 400, 'shootout never ends');
      assert.equal(rec.kicker, (t + steps - 1) % 2, 'kickers alternate');
    }
    assert.ok(sh.goals[sh.winner] > sh.goals[1 - sh.winner]);
    assert.ok(Math.abs(sh.kicks[0] - sh.kicks[1]) <= 1);
    if (sh.kicks[0] <= 5 && sh.kicks[1] <= 5) {
      // decided in regulation: the loser really had no way back
      const loser = 1 - sh.winner;
      const maxLoser = sh.goals[loser] + (5 - sh.kicks[loser]);
      assert.ok(maxLoser < sh.goals[sh.winner]);
    } else {
      assert.equal(sh.kicks[0], sh.kicks[1], 'sudden death ends after equal kicks');
    }
    assert.throws(() => sh.step({ kick: 0, dive: 0 }), /over/);
  }
});

test('outcome frequencies match the model (goal / saved / miss)', () => {
  const pairs = [[0, 0], [0, 2], [1, 1], [4, 4], [3, 5], [2, 3], [5, 3]];
  const rngOutcome = PA.makeRng('freq');
  for (const [k, d] of pairs) {
    const n = 20000;
    const c = { goal: 0, saved: 0, miss: 0 };
    let done = 0;
    while (done < n) {
      const players = humanPlayers('q', classic);
      const sh = PA.engine.createShootout({ players, rules: classic, rngOutcome, faultRng: PA.makeRng('f'), firstKicker: 0, opts: {} });
      while (!sh.done && done < n) { c[sh.step({ kick: k, dive: d }).result]++; done++; }
    }
    const pm = classic.miss[k];
    const ps = (1 - pm) * classic.save[k][d];
    const pg = (1 - pm) * (1 - classic.save[k][d]);
    for (const [name, p] of [['miss', pm], ['saved', ps], ['goal', pg]]) {
      const se = Math.sqrt(p * (1 - p) / n);
      assert.ok(Math.abs(c[name] / n - p) < 5 * se + 1e-9, name + ' for ' + k + '/' + d + ': ' + c[name] / n + ' vs ' + p);
    }
  }
});

// ------------------------------------------------------------------ matches
const bot = (kick, dive) => ({ kick, dive });

test('a match is fully determined by its seed', () => {
  const a = { name: 'A', bot: bot((c) => c.rng.int(6), (c) => c.rng.int(6)) };
  const b = { name: 'B', bot: bot((c) => c.rng.int(6), (c) => c.rng.int(6)) };
  // timing is the only thing that may differ between two runs
  const run = (seed) => {
    const r = PA.engine.playMatch({ a, b, rules: classic, seed, shootouts: 51, log: true });
    delete r.avgCallMs;
    return r;
  };
  assert.deepEqual(run('s1'), run('s1'));
  assert.notDeepEqual(run('s1').log, run('s2').log);
});

test('match bookkeeping adds up', () => {
  const r = PA.engine.playMatch({
    a: { name: 'A', bot: bot((c) => c.rng.int(6), (c) => c.rng.int(6)) },
    b: { name: 'B', bot: bot(() => 0, () => 0) },
    rules: classic, seed: 'books', shootouts: 40, log: true
  });
  assert.equal(r.wins[0] + r.wins[1], 40);
  assert.equal(r.log.length, r.kicks[0] + r.kicks[1]);
  assert.equal(r.goals[0] + r.saves[1] + r.misses[0], r.kicks[0]);
  assert.equal(r.goals[1] + r.saves[0] + r.misses[1], r.kicks[1]);
  assert.equal(r.kickHist[0].reduce((x, y) => x + y, 0), r.kicks[0]);
  assert.equal(r.diveHist[1].reduce((x, y) => x + y, 0), r.kicks[0]);
  // B always shoots at zone 0
  assert.equal(r.kickHist[1][0], r.kicks[1]);
  // shootouts alternate who kicks first
  const firsts = [];
  r.log.forEach((rec) => { if (firsts[rec.shootout] === undefined) firsts[rec.shootout] = rec.kicker; });
  assert.equal(firsts[1], 0); assert.equal(firsts[2], 1); assert.equal(firsts[3], 0);
});

test('bots see what they should: own perspective, history, scores', () => {
  const seen = [];
  const spy = bot((c) => { seen.push({ role: 'kick', c: JSON.parse(JSON.stringify({ ...c, rng: 0 })) }); return 1; },
    (c) => { seen.push({ role: 'dive', c: JSON.parse(JSON.stringify({ ...c, rng: 0 })) }); return 4; });
  PA.engine.playMatch({
    a: { name: 'spy', bot: spy }, b: { name: 'dummy', bot: bot(() => 2, () => 5) },
    rules: classic, seed: 'view', shootouts: 3
  });
  const first = seen[0];
  assert.equal(first.role, 'kick');
  assert.deepEqual(first.c.history, []);
  assert.equal(first.c.shootout, 1);
  assert.equal(first.c.last, null);
  const second = seen[1];
  assert.equal(second.role, 'dive');
  assert.equal(second.c.history.length, 1);
  assert.deepEqual(second.c.theirKicks, []);          // the dummy has not kicked yet
  assert.deepEqual(second.c.theirDives, [5]);         // but it dived to 5 against my kick
  assert.deepEqual(second.c.myKicks, [1]);
  assert.equal(second.c.history[0].role, 'kick');
  const third = seen[2];
  assert.deepEqual(third.c.theirKicks, [2]);
  assert.equal(third.c.history[1].role, 'dive');
  assert.equal(third.c.history[1].kick, 2);
  assert.equal(third.c.history[1].dive, 4);
  // score and kick counters are from the bot's own point of view
  seen.forEach((s) => {
    assert.ok(s.c.taken.me >= 0 && s.c.taken.them >= 0);
    assert.ok(s.c.score.me <= s.c.taken.me && s.c.score.them <= s.c.taken.them);
  });
});

test('misbehaving bots never stop a match; the problems are counted', () => {
  const rng = PA.makeRng('x');
  const cases = {
    throws: bot(() => { throw new Error('boom'); }, () => { throw new TypeError('bad'); }),
    undef: bot(() => undefined, () => null),
    wrongRange: bot(() => 6, () => -2),
    wrongType: bot(() => ({ zone: 1 }), () => 'middle'),
    nan: bot(() => NaN, () => 1.5)
  };
  for (const [name, b] of Object.entries(cases)) {
    const r = PA.engine.playMatch({ a: { name, bot: b }, b: { name: 'ok', bot: bot(() => rng.int(6), () => rng.int(6)) }, rules: classic, seed: name, shootouts: 10 });
    assert.equal(r.wins[0] + r.wins[1], 10, name);
    assert.equal(r.faults[0], r.kicks[0] + r.kicks[1], name + ': every call is a fault');
    assert.equal(r.faults[1], 0);
    assert.ok(r.faultNotes[0].length >= 1 && r.faultNotes[0].length <= 3);
    assert.ok(r.faultNotes[0][0].message.length > 0);
  }
  // a bot that only defines one role is fine: the other role is played at random
  const onlyKick = PA.engine.playMatch({ a: { name: 'k', bot: { kick: () => 0 } }, b: { name: 'd', bot: { dive: () => 0 } }, rules: classic, seed: 'one', shootouts: 10 });
  assert.equal(onlyKick.faults[0] + onlyKick.faults[1], 0);
  // legal answers in every accepted form
  const forms = PA.engine.playMatch({ a: { name: 'f', bot: bot(() => 'tl', () => ' br ') }, b: { name: 'g', bot: bot(() => 5, () => 2) }, rules: classic, seed: 'forms', shootouts: 5 });
  assert.equal(forms.faults[0] + forms.faults[1], 0);
});

test('Math.random inside a bot is seeded and restored afterwards', () => {
  const original = Math.random;
  const mk = () => ({ name: 'mr', bot: bot(() => Math.floor(Math.random() * 6), () => Math.floor(Math.random() * 6)) });
  const run = () => PA.engine.playMatch({ a: mk(), b: mk(), rules: classic, seed: 'mr', shootouts: 20, log: true });
  assert.deepEqual(run().log, run().log);
  assert.equal(Math.random, original);
  // ... even when the bot throws
  PA.engine.playMatch({ a: { name: 't', bot: bot(() => { throw new Error('x'); }, () => 0) }, b: mk(), rules: classic, seed: 't', shootouts: 2 });
  assert.equal(Math.random, original);
});

test('uniform random play is a fair coin and scores like the matrix says', () => {
  const mk = (n) => ({ name: n, bot: bot((c) => c.rng.int(6), (c) => c.rng.int(6)) });
  const r = PA.engine.playMatch({ a: mk('A'), b: mk('B'), rules: classic, seed: 'fair', shootouts: 3001 });
  const share = r.wins[0] / 3001;
  assert.ok(Math.abs(share - 0.5) < 0.04, 'win share ' + share);
  let mean = 0;
  classic.goal.forEach((row) => row.forEach((v) => { mean += v / 36; }));
  const rate = (r.goals[0] + r.goals[1]) / (r.kicks[0] + r.kicks[1]);
  assert.ok(Math.abs(rate - mean) < 0.01, 'goal rate ' + rate + ' vs ' + mean);
});

// ------------------------------------------------------------------ tournament maths
test('pairs() lists every pair once', () => {
  assert.deepEqual(PA.tournament.pairs(3), [[0, 1], [0, 2], [1, 2]]);
  assert.equal(PA.tournament.pairs(12).length, 66);
});

test('aggregate() adds up and sorts', () => {
  const bots = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];
  const fake = (w0, w1, g0, g1, k0, k1) => ({
    shootouts: w0 + w1, wins: [w0, w1], goals: [g0, g1], kicks: [k0, k1], saves: [k1 - g1 - 1, k0 - g0 - 1], misses: [1, 1],
    faults: [0, 0], kickHist: [[1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 6]], diveHist: [[6, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1]]
  });
  const matches = [
    { i: 0, j: 1, result: fake(60, 41, 70, 50, 100, 100) },
    { i: 0, j: 2, result: fake(30, 71, 40, 80, 100, 100) },
    { i: 1, j: 2, result: fake(51, 50, 60, 60, 100, 100) }
  ];
  const agg = PA.tournament.aggregate(bots, matches, 0.7);
  const byName = Object.fromEntries(agg.rows.map((r) => [r.name, r]));
  // everybody wins one match and loses one: the order is decided by shootouts won
  for (const n of ['A', 'B', 'C']) { assert.equal(byName[n].wins, 1, n); assert.equal(byName[n].losses, 1, n); }
  assert.deepEqual(agg.rows.map((r) => r.name), ['C', 'B', 'A']);
  assert.equal(byName.A.shootoutWins, 90); assert.equal(byName.A.shootoutLosses, 112);
  assert.equal(byName.A.goalsFor, 110); assert.equal(byName.A.goalsAgainst, 130);
  assert.ok(Math.abs(byName.A.scoreRate - 110 / 200) < 1e-12);
  assert.ok(Math.abs(byName.A.kickEdge - (110 / 200 - 0.7)) < 1e-12);
  assert.ok(Math.abs(agg.matrix[0][1] - 60 / 101) < 1e-12);
  assert.ok(Math.abs(agg.matrix[1][0] - 41 / 101) < 1e-12);
  assert.equal(agg.matrix[0][0], null);
});

test('stats helpers', () => {
  assert.deepEqual(PA.stats.histogram([0, 0, 5, 3, 9, -1]), [2, 0, 0, 1, 0, 1]);
  assert.equal(PA.stats.entropy01([5, 0, 0, 0, 0, 0]), 0);
  assert.ok(Math.abs(PA.stats.entropy01([2, 2, 2, 2, 2, 2]) - 1) < 1e-12);
  assert.equal(PA.stats.entropy01([0, 0, 0, 0, 0, 0]), 0);
  assert.equal(PA.stats.repeatRate([1]), 0);
  assert.equal(PA.stats.repeatRate([1, 1, 1, 2]), 2 / 3);
});
