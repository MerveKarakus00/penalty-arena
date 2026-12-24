'use strict';
// The browser side of the sandbox (js/sandbox.js), exercised in Node where there is no
// Worker: this is the path a browser without workers takes (the project's own bots run
// in the page), and it must give exactly the numbers the real sandbox gives.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const PA = require('../tools/node-env.js');
globalThis.PA = PA;
require('../js/sandbox.js');

const def = PA.rulesets.def('classic');
const jobRules = { id: def.id, miss: def.miss, save: def.save };
const builtin = (id, trusted) => ({ form: 'expr', code: PA.getBot(id).source, factory: trusted === false ? undefined : PA.getBot(id).factory });
const labBot = (code) => ({ form: 'body', code });

// the real thing: a vm context that runs the same script a worker would run
function inVm(entries, jobs) {
  const built = PA.buildRunnerScript(entries.map((e) => ({ form: e.form, code: e.code })));
  const ctx = vm.createContext({});
  vm.runInContext(built.script, ctx, { timeout: 5000, filename: 'bots.js' });
  return jobs.map((job) => JSON.parse(vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify(job) + '))', ctx, { timeout: 5000 })));
}
const strip = (r) => { const c = JSON.parse(JSON.stringify(r)); delete c.avgCallMs; delete c.logs; return c; };

test('without Worker, the self-test says so and the sandbox reports itself unavailable', async () => {
  assert.equal(typeof Worker, 'undefined');
  assert.equal(await PA.sandbox.selfTest(), false);
  assert.equal(PA.sandbox.available(), false);
});

test('fallback: a match between built-in bots equals the one played in the real sandbox', async () => {
  const job = { kind: 'match', rules: jobRules, a: 0, b: 1, seed: 'parity', shootouts: 41, log: true };
  const local = await PA.sandbox.run([builtin('statistician'), builtin('copycat')], job);
  const [real] = inVm([builtin('statistician'), builtin('copycat')], [job]);
  assert.ok(local.ok, JSON.stringify(local.error));
  assert.deepEqual(strip(local.result), strip(real.result));
});

test('fallback: bots that do not ship with the page are refused, never run in the page', async () => {
  const lab = await PA.sandbox.run([labBot('function create() { return { kick() { return 0; }, dive() { return 0; } }; }')],
    { kind: 'probe', rules: jobRules, bot: 0, seed: 'x' });
  assert.equal(lab.ok, false);
  assert.equal(lab.error.phase, 'unsupported');
  // a built-in whose entry carries no factory (community bots) is refused as well
  const community = await PA.sandbox.run([builtin('lefty', false)], { kind: 'probe', rules: jobRules, bot: 0, seed: 'x' });
  assert.equal(community.error.phase, 'unsupported');
  // one untrusted entry in a pair is enough to refuse the whole job
  const mixed = await PA.sandbox.run([builtin('lefty'), labBot('function create() { return {}; }')],
    { kind: 'match', rules: jobRules, a: 0, b: 1, seed: 'x', shootouts: 3 });
  assert.equal(mixed.ok, false);
});

test('fallback: running a bot in the page does not touch the page globals', async () => {
  const keys = Object.keys(globalThis).sort().join();
  const consoleBefore = globalThis.console;
  const mathRandom = Math.random;
  await PA.sandbox.run([builtin('gambler'), builtin('regret')], { kind: 'match', rules: jobRules, a: 0, b: 1, seed: 'g', shootouts: 15 });
  assert.equal(globalThis.console, consoleBefore, 'console must stay as it is');
  assert.equal(Math.random, mathRandom, 'Math.random must be restored');
  assert.equal(Object.keys(globalThis).sort().join(), keys, 'no new globals');
  assert.equal(typeof PA.run, 'undefined', 'the page namespace gets no run()');
});

test('fallback: an interactive session gives the same kicks as the real sandbox for the same inputs', async () => {
  const humanInputs = [0, 3, 5, 1, 4, 2, 0, 5, 3, 1, 2, 4];
  const sessionJobs = [{ kind: 'session-init', rules: jobRules, bot: 0, seed: 'sess', humanSide: 0, firstKicker: 0, humanName: 'Me' }];
  const session = PA.sandbox.openSession(builtin('mind-reader'));
  const local = [];
  let out = await session.send(sessionJobs[0]);
  local.push(out);
  for (let i = 0; i < humanInputs.length && out.ok && out.pending; i++) {
    const input = out.pending.needKick ? { kick: humanInputs[i] } : { dive: humanInputs[i] };
    const job = { kind: 'session-step', input };
    sessionJobs.push(job);
    out = await session.send(job);
    local.push(out);
  }
  session.close();
  const real = inVm([builtin('mind-reader')], sessionJobs);
  assert.equal(local.length, real.length);
  local.forEach((l, i) => assert.deepEqual(strip(l), strip(real[i]), 'step ' + i));
  const closed = await session.send({ kind: 'session-step', input: { kick: 0 } });
  assert.equal(closed.ok, false, 'a closed session answers with an error');
});

test('fallback: a session for a bot without factory is refused with a clear error', async () => {
  const session = PA.sandbox.openSession(labBot('function create() { return {}; }'));
  const out = await session.send({ kind: 'session-init', rules: jobRules, bot: 0, seed: 's', humanSide: 0, firstKicker: 0 });
  assert.equal(out.ok, false);
  assert.equal(out.error.phase, 'unsupported');
  session.close();
});

test('fallback: a tournament runs, is repeatable, and names the bots it had to leave out', async () => {
  const ids = ['lefty', 'copycat', 'statistician', 'equilibrium'];
  const bots = ids.map((id) => ({ id, name: PA.getBot(id).name, entry: builtin(id) }));
  bots.push({ id: 'outsider', name: 'Outsider', entry: labBot('function create() { return { kick() { return 1; }, dive() { return 1; } }; }') });
  const options = () => ({ bots, rulesDef: def, shootouts: 21, seed: 'fb', concurrency: 2 });
  const progress = [];
  const first = await PA.sandbox.tournament(Object.assign(options(), { onProgress: (d, t) => progress.push([d, t]) }));
  const second = await PA.sandbox.tournament(options());
  assert.ok(first.ok);
  assert.equal(first.aggregate.rows.length, 4);
  assert.deepEqual(first.disqualified.map((d) => d.id), ['outsider']);
  assert.match(first.disqualified[0].reason, /Web Workers/);
  assert.ok(progress.length >= 5 + 6, 'progress is reported');
  assert.deepEqual(first.aggregate, second.aggregate);
});

test('annotate: stack lines of the worker script become lines of the bot\'s own code', () => {
  const code = [
    'function create(env) {',        // 1
    '  return {',                    // 2
    '    kick(ctx) {',               // 3
    '      return nope + 1;',        // 4  <- the bot's mistake
    '    },',                        // 5
    '    dive(ctx) { return 0; }',   // 6
    '  };',                          // 7
    '}'                              // 8
  ].join('\n');
  const entries = [labBot(code)];
  const built = PA.buildRunnerScript(entries);
  const ctx = vm.createContext({});
  vm.runInContext(built.script, ctx, { timeout: 5000, filename: 'blob:null/0f0f-1234' });
  const raw = JSON.parse(vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify({ kind: 'probe', rules: jobRules, bot: 0, seed: 'q' }) + '))', ctx, { timeout: 5000 }));
  assert.ok(raw.ok);
  assert.ok(raw.probe.faults > 0);
  const out = PA.sandbox.annotate(raw, built);
  assert.match(out.probe.faultNotes[0].message, /bot code, line 4\b/);
  assert.doesNotMatch(JSON.stringify(out), /blob:/);
  // a failure while loading carries its own stack: same treatment
  const err = PA.sandbox.annotate({ ok: false, error: { message: 'boom', stack: 'Error: boom\n    at create (blob:null/abcd:' + (built.segments[0].start + 1) + ':9)' } }, built);
  assert.equal(err.error.line, 2);
  assert.match(err.error.stack, /bot code, line 2/);
});
