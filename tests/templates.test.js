'use strict';
// The Bot Lab's starter templates must work the way a newcomer would use them: loaded
// as they are, run in the sandbox, on every pitch, without a single invalid move.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const PA = require('../tools/node-env.js');
globalThis.PA = PA;
require('../js/templates.js');

function runInSandbox(code, job) {
  const built = PA.buildRunnerScript([{ form: 'body', code }]);
  const ctx = vm.createContext({});
  vm.runInContext(built.script, ctx, { timeout: 5000, filename: 'template.js' });
  return JSON.parse(vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify(job) + '))', ctx, { timeout: 5000 }));
}

test('templates have an id, a code text and names in English and Turkish', () => {
  assert.ok(PA.templates.length >= 5);
  assert.equal(new Set(PA.templates.map((t) => t.id)).size, PA.templates.length);
  PA.templates.forEach((t) => {
    assert.match(t.id, /^[a-z][a-z0-9-]*$/);
    assert.ok(t.name.en && t.name.tr, t.id);
    assert.ok(typeof t.code === 'string' && t.code.includes('function create'), t.id);
  });
});

test('every template passes the Lab check on every pitch with zero invalid moves', () => {
  PA.templates.forEach((t) => {
    PA.rulesets.ids().forEach((rid) => {
      const d = PA.rulesets.def(rid);
      const out = runInSandbox(t.code, { kind: 'probe', rules: { id: d.id, miss: d.miss, save: d.save }, bot: 0, seed: 'lab' });
      assert.ok(out.ok, t.id + ' on ' + rid + ': ' + JSON.stringify(out.error));
      assert.ok(out.probe.ok, t.id + ' on ' + rid + ': ' + JSON.stringify(out.probe.error));
      assert.equal(out.probe.faults, 0, t.id + ' on ' + rid + ': ' + JSON.stringify(out.probe.faultNotes));
    });
  });
});

test('every template can play a whole match against a built-in bot', () => {
  const d = PA.rulesets.def('classic');
  PA.templates.forEach((t) => {
    const built = PA.buildRunnerScript([{ form: 'body', code: t.code }, { form: 'expr', code: PA.getBot('statistician').source }]);
    const ctx = vm.createContext({});
    vm.runInContext(built.script, ctx, { timeout: 5000 });
    const job = { kind: 'match', rules: { id: d.id, miss: d.miss, save: d.save }, a: 0, b: 1, seed: 't', shootouts: 31 };
    const out = JSON.parse(vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify(job) + '))', ctx, { timeout: 5000 }));
    assert.ok(out.ok, t.id + ' ' + JSON.stringify(out.error));
    assert.equal(out.result.faults[0], 0, t.id + ' faults');
  });
});

test('the Equilibrium template is as good as its word: about 50% against the best bots', () => {
  const nash = PA.templates.find((t) => t.id === 'nash');
  const d = PA.rulesets.def('classic');
  const built = PA.buildRunnerScript([{ form: 'body', code: nash.code }, { form: 'expr', code: PA.getBot('mind-reader').source }]);
  const ctx = vm.createContext({});
  vm.runInContext(built.script, ctx, { timeout: 5000 });
  const job = { kind: 'match', rules: { id: d.id, miss: d.miss, save: d.save }, a: 0, b: 1, seed: 'nash', shootouts: 301 };
  const out = JSON.parse(vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify(job) + '))', ctx, { timeout: 10000 }));
  const rate = out.result.wins[0] / out.result.shootouts;
  assert.ok(rate > 0.38 && rate < 0.62, 'win rate ' + rate);
});
