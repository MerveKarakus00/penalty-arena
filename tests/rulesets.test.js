'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const PA = require('../tools/node-env.js');

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, (msg || '') + ' expected ' + b + ' got ' + a);

test('there are four pitches with unique kebab-case ids, classic first', () => {
  const ids = PA.rulesets.ids();
  assert.equal(ids[0], 'classic');
  assert.equal(new Set(ids).size, ids.length);
  ids.forEach((id) => assert.match(id, /^[a-z][a-z0-9-]*$/));
  assert.ok(ids.length >= 4);
});

test('every pitch is described in English and Turkish', () => {
  PA.rulesets.list.forEach((r) => {
    ['name', 'blurb'].forEach((k) => {
      assert.ok(r[k] && typeof r[k].en === 'string' && r[k].en.length > 3, r.id + ' ' + k + '.en');
      assert.ok(r[k] && typeof r[k].tr === 'string' && r[k].tr.length > 3, r.id + ' ' + k + '.tr');
    });
  });
});

test('miss and save numbers are probabilities in the right shape', () => {
  PA.rulesets.list.forEach((r) => {
    assert.equal(r.miss.length, 6, r.id);
    assert.equal(r.save.length, 6, r.id);
    r.miss.forEach((m) => { assert.ok(m >= 0 && m < 0.5, r.id + ' miss ' + m); });
    r.save.forEach((row) => {
      assert.equal(row.length, 6, r.id);
      row.forEach((s) => assert.ok(s >= 0 && s < 1, r.id + ' save ' + s));
    });
    // diving the right way must always be the best way to keep (otherwise the game makes no sense)
    for (let k = 0; k < 6; k++) {
      const best = Math.max.apply(null, r.save[k]);
      assert.equal(r.save[k][k], best, r.id + ': diving to the shot zone ' + k + ' should save the most');
    }
  });
});

test('goal chance = (1 - miss) * (1 - save)', () => {
  PA.rulesets.list.forEach((r) => {
    const rules = PA.rulesets.get(r.id);
    for (let k = 0; k < 6; k++) for (let d = 0; d < 6; d++) {
      near(rules.goal[k][d], (1 - r.miss[k]) * (1 - r.save[k][d]), 1e-12, r.id + ' [' + k + '][' + d + ']');
    }
  });
});

test('the equilibrium really is one: nobody can gain by changing a pure choice', () => {
  PA.rulesets.list.forEach((r) => {
    const rules = PA.rulesets.get(r.id);
    const eq = PA.equilibrium(rules);
    near(eq.kick.reduce((a, b) => a + b, 0), 1, 1e-9, r.id + ' kick mix sums to 1');
    near(eq.dive.reduce((a, b) => a + b, 0), 1, 1e-9, r.id + ' dive mix sums to 1');
    eq.kick.concat(eq.dive).forEach((p) => assert.ok(p >= 0));
    // against the keeper's mix, no shot scores more than the value
    for (let k = 0; k < 6; k++) {
      let v = 0;
      for (let d = 0; d < 6; d++) v += eq.dive[d] * rules.goal[k][d];
      assert.ok(v <= eq.value + 1e-9, r.id + ' shot ' + k + ' scores ' + v + ' > ' + eq.value);
    }
    // against the kicker's mix, no dive concedes less than the value
    for (let d = 0; d < 6; d++) {
      let v = 0;
      for (let k = 0; k < 6; k++) v += eq.kick[k] * rules.goal[k][d];
      assert.ok(v >= eq.value - 1e-9, r.id + ' dive ' + d + ' concedes ' + v + ' < ' + eq.value);
    }
  });
});

test('the numbers quoted in the About page and README are the true ones', () => {
  const v = (id) => PA.equilibrium(PA.rulesets.get(id)).value;
  near(v('classic'), 0.7403, 5e-5);
  near(v('rainy'), 0.7233, 5e-5);
  near(v('rookie'), 0.7933, 5e-5);
  near(v('windy'), 0.7349, 5e-5);
});

test('an unknown pitch id falls back to the first one instead of crashing', () => {
  assert.equal(PA.rulesets.def('no-such-pitch').id, 'classic');
});
