'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const PA = require('../tools/node-env.js');

const classicDef = PA.rulesets.def('classic');
const jobRules = { id: classicDef.id, miss: classicDef.miss, save: classicDef.save };
const classic = PA.rulesets.get('classic');

// Run a job exactly the way the browser worker does: build the script, run it in an
// isolated context and call PA.run(job).
function sandbox(entries, job, timeout) {
  const built = PA.buildRunnerScript(entries);
  const ctx = vm.createContext({});
  vm.runInContext(built.script, ctx, { timeout: timeout || 5000, filename: 'bots.js' });
  const out = JSON.parse(vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify(job) + '))', ctx, { timeout: timeout || 5000 }));
  return { out, built, ctx };
}
const builtin = (id) => ({ form: 'expr', code: PA.getBot(id).source });
const body = (code) => ({ form: 'body', code });

test('a built-in bot gives the same match inside the sandbox as outside', () => {
  for (const [x, y] of [['statistician', 'lefty'], ['mind-reader', 'regret'], ['equilibrium', 'coin-flip']]) {
    const { out } = sandbox([builtin(x), builtin(y)], { kind: 'match', rules: jobRules, a: 0, b: 1, seed: 'same', shootouts: 61, log: true });
    assert.ok(out.ok, JSON.stringify(out.error));
    const direct = PA.engine.playMatch({
      a: { name: PA.getBot(x).name, bot: PA.makeBot(PA.getBot(x).factory, classic) },
      b: { name: PA.getBot(y).name, bot: PA.makeBot(PA.getBot(y).factory, classic) },
      rules: classic, seed: 'same', shootouts: 61, log: true
    });
    delete direct.avgCallMs; delete out.result.avgCallMs;
    assert.deepEqual(out.result, JSON.parse(JSON.stringify(direct)), x + ' vs ' + y);
  }
});

test('Lab-format bots (script with create()) work, helpers outside create() included', () => {
  const code = [
    'const ORDER = [5, 4, 3, 2, 1, 0];',
    'function pick(i) { return ORDER[i % 6]; }',
    'function create(env) {',
    '  let n = 0;',
    '  return { name: "Backwards", author: "me", kick() { return pick(n++); }, dive() { return 0; } };',
    '}'
  ].join('\n');
  const { out } = sandbox([body(code)], { kind: 'probe', rules: jobRules, bot: 0, seed: 'p' });
  assert.ok(out.ok);
  assert.ok(out.probe.ok);
  assert.equal(out.probe.info.name, 'Backwards');
  assert.equal(out.probe.info.author, 'me');
  assert.equal(out.probe.faults, 0);
  assert.deepEqual(out.probe.warnings, []);
});

test('const create = () => ({...}) also works', () => {
  const { out } = sandbox([body('const create = () => ({ name: "Arrow", kick: () => 1, dive: () => 2 });')], { kind: 'probe', rules: jobRules, bot: 0, seed: 'p' });
  assert.ok(out.probe.ok);
  assert.equal(out.probe.info.name, 'Arrow');
});

test('friendly errors for broken bots', () => {
  const cases = [
    ['no create', 'const x = 1;', /create/],
    ['create returns nothing', 'function create() {}', /return an object/],
    ['no methods', 'function create() { return { name: "x" }; }', /kick\(ctx\) or a dive\(ctx\)/],
    ['create throws', 'function create() { throw new Error("nope"); }', /nope/]
  ];
  for (const [label, code, re] of cases) {
    const { out } = sandbox([body(code)], { kind: 'probe', rules: jobRules, bot: 0, seed: 'p' });
    assert.ok(out.ok, label);
    assert.equal(out.probe.ok, false, label);
    assert.match(out.probe.error.message, re, label);
  }
});

test('a bot that returns junk is playable, with warnings and notes', () => {
  const { out } = sandbox([body('function create() { return { kick() { return "middle"; }, dive() { throw new RangeError("oops"); } }; }')],
    { kind: 'probe', rules: jobRules, bot: 0, seed: 'p' });
  assert.ok(out.probe.ok);
  assert.ok(out.probe.faults > 0);
  assert.ok(out.probe.warnings.includes('faults'));
  assert.match(out.probe.faultNotes[0].message, /must return a zone|threw/);
});

test('a syntax error is reported with the line in the bot\'s own code', () => {
  const code = ['function create() {', '  return {', '    kick() { return 1 +; },', '    dive() { return 2; }', '  };', '}'].join('\n');
  const built = PA.buildRunnerScript([builtin('lefty'), body(code)]);
  const ctx = vm.createContext({});
  let err = null;
  try { vm.runInContext(built.script, ctx, { filename: 'bots.js' }); } catch (e) { err = e; }
  assert.ok(err, 'must throw');
  assert.equal(err.name, 'SyntaxError');
  const line = parseInt(/bots\.js:(\d+)/.exec(err.stack)[1], 10);
  assert.deepEqual(PA.mapScriptLine(line, built.segments), { index: 1, line: 3 });
});

test('an endless loop is stopped by the timeout', () => {
  const code = 'function create() { return { kick() { while (true) {} }, dive() { return 0; } }; }';
  assert.throws(() => sandbox([body(code), builtin('lefty')], { kind: 'match', rules: jobRules, a: 0, b: 1, seed: 's', shootouts: 3 }, 300), /timed out/);
});

test('console.log is captured (and limited), never printed', () => {
  const code = 'function create() { return { kick(ctx) { console.log("round", ctx.history.length); console.warn({a: 1}); return 0; }, dive() { return 0; } }; }';
  const { out } = sandbox([body(code), builtin('coin-flip')], { kind: 'match', rules: jobRules, a: 0, b: 1, seed: 's', shootouts: 20 });
  assert.ok(out.ok);
  assert.ok(out.logs.length > 0 && out.logs.length <= 60);
  assert.equal(out.logs[0], 'round 0');
  assert.match(out.logs[1], /^warn: \{"a":1\}$/);
});

test('dangerous globals are removed, and bots cannot tamper with the engine', () => {
  const script = PA.sources.scrub;
  const world = { fetch: () => 1, XMLHttpRequest: function () {}, WebSocket: function () {}, importScripts: () => 1, indexedDB: {}, caches: {}, Worker: function () {}, BroadcastChannel: function () {}, keep: 1 };
  world.self = world;
  const ctx = vm.createContext(world);
  vm.runInContext(script, ctx);
  for (const k of ['fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'indexedDB', 'caches', 'Worker', 'BroadcastChannel']) {
    assert.equal(vm.runInContext('typeof ' + k, ctx), 'undefined', k);
    assert.throws(() => vm.runInContext('"use strict"; ' + k + ' = 1', ctx), (e) => e.name === 'TypeError', k + ' must be read-only');
  }
  assert.equal(vm.runInContext('keep', ctx), 1);

  // the built script freezes the namespace before any bot code runs
  const evil = 'function create() { try { PA.engine.playMatch = () => { throw new Error("hacked"); }; } catch (e) { console.log("blocked"); } try { PA.limits.callMs = 1e9; } catch (e) { console.log("blocked2"); } return { kick() { return 0; }, dive() { return 0; } }; }';
  const { out } = sandbox([body(evil), builtin('coin-flip')], { kind: 'match', rules: jobRules, a: 0, b: 1, seed: 's', shootouts: 3 });
  assert.ok(out.ok, JSON.stringify(out.error));
  assert.deepEqual(out.logs, ['blocked', 'blocked2']);
});

test('bad jobs are answered with an error, not a crash', () => {
  const { out } = sandbox([builtin('lefty')], { kind: 'dance', rules: jobRules });
  assert.equal(out.ok, false);
  assert.match(out.error.message, /Unknown job/);
  const bad = sandbox([builtin('lefty')], { kind: 'probe', rules: { id: 'x', miss: [1], save: [] }, bot: 0, seed: 's' });
  assert.equal(bad.out.ok, false);
  assert.match(bad.out.error.message, /miss/);
});

test('match errors name the bot that failed to build', () => {
  const { out } = sandbox([builtin('lefty'), body('function create() { throw new Error("no way"); }')], { kind: 'match', rules: jobRules, a: 0, b: 1, seed: 's', shootouts: 3 });
  assert.equal(out.ok, false);
  assert.equal(out.error.phase, 'create');
  assert.equal(out.error.botIndex, 1);
  assert.match(out.error.message, /no way/);
});

// ------------------------------------------------------------------ interactive sessions
test('a session lets a human play a whole shootout against a bot that remembers', () => {
  const entries = [builtin('statistician')];
  const built = PA.buildRunnerScript(entries);
  const ctx = vm.createContext({});
  vm.runInContext(built.script, ctx);
  const run = (job) => JSON.parse(vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify(job) + '))', ctx));

  const init = run({ kind: 'session-init', rules: jobRules, bot: 0, humanSide: 0, seed: 'sess', firstKicker: 0 });
  assert.ok(init.ok, JSON.stringify(init.error));
  assert.equal(init.info.name, 'Statistician');
  assert.deepEqual(init.pending, { kicker: 0, keeper: 1, needKick: true, needDive: false });

  // the human always shoots top-left; the Statistician learns to dive there
  let rec, step = 0, kicksAtTL = 0;
  for (let s = 1; s <= 12; s++) {
    let r;
    do {
      const needKick = (r || init).pending ? (r || init).pending.needKick : true;
      const input = needKick ? { kick: 0 } : { dive: 3 };
      r = run({ kind: 'session-step', input });
      assert.ok(r.ok, JSON.stringify(r.error));
      rec = r.rec;
      step++;
      if (rec.kicker === 0) { kicksAtTL++; assert.equal(rec.kick, 0); }
    } while (!rec.done);
    assert.ok(rec.winner === 0 || rec.winner === 1);
    if (s < 12) {
      const next = run({ kind: 'session-next', firstKicker: s % 2 });
      assert.ok(next.ok);
      assert.equal(next.index, s + 1);
      r = { pending: next.pending };
      init.pending = next.pending;
    }
  }
  const last = run({ kind: 'session-step', input: { kick: 0 } });
  assert.equal(last.ok, false, 'no stepping after the final shootout is over');
});

test('a session refuses missing input and reports bad bots', () => {
  const built = PA.buildRunnerScript([builtin('lefty')]);
  const ctx = vm.createContext({});
  vm.runInContext(built.script, ctx);
  const run = (job) => JSON.parse(vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify(job) + '))', ctx));
  assert.equal(run({ kind: 'session-step', input: {} }).ok, false); // nothing started yet
  const init = run({ kind: 'session-init', rules: jobRules, bot: 0, humanSide: 1, seed: 's', firstKicker: 0 });
  assert.ok(init.ok);
  assert.deepEqual(init.pending, { kicker: 0, keeper: 1, needKick: false, needDive: true });
  const r = run({ kind: 'session-step', input: {} });
  assert.equal(r.ok, false);
  assert.match(r.error.message, /needs input\.dive/);
  const ok = run({ kind: 'session-step', input: { dive: 2 } });
  assert.ok(ok.ok);
  assert.equal(ok.rec.kick, 0); // Lefty always shoots top-left
  assert.equal(ok.rec.dive, 2);
});
