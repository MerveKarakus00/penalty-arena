'use strict';
// Guard rails for pull requests that add a bot. Every file listed in a manifest is
// checked: it must register one bot, the bot must be well-formed, and it must play on
// every pitch without a single invalid move.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PA = require('../tools/node-env.js');

const root = PA.rootDir;
const communityFiles = fs.readdirSync(path.join(root, 'community/bots')).filter((f) => f.endsWith('.js'));

test('every file in community/bots/ is listed in community/manifest.js (and the other way round)', () => {
  const listedCommunity = PA.botFiles.filter((f) => f.startsWith('community/bots/')).map((f) => path.basename(f));
  assert.deepEqual(communityFiles.slice().sort(), listedCommunity.slice().sort());
  PA.botFiles.forEach((f) => assert.ok(fs.existsSync(path.join(root, f)), f + ' exists'));
  assert.equal(new Set(PA.botFiles).size, PA.botFiles.length, 'no file is listed twice');
});

test('bot ids are unique kebab-case words, and every file registers exactly one bot', () => {
  const ids = PA.bots.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length, 'unique ids');
  ids.forEach((id) => assert.match(id, /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, id));
  assert.equal(PA.bots.length, PA.botFiles.length, 'one bot per file');
  PA.botFiles.forEach((f) => {
    const code = fs.readFileSync(path.join(root, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.equal((code.match(/PA\.registerBot\(/g) || []).length, 1, f + ' calls PA.registerBot once');
  });
});

test('metadata is complete: name, author, emoji, level 1-5, blurb in English and Turkish', () => {
  PA.bots.forEach((b) => {
    assert.ok(b.name && b.name.length <= 24, b.id + ' name');
    assert.ok(b.author, b.id + ' author');
    assert.ok(b.emoji, b.id + ' emoji');
    assert.ok(b.level >= 1 && b.level <= 5, b.id + ' level');
    assert.ok(b.blurb && b.blurb.en && b.blurb.tr, b.id + ' blurb needs en and tr');
    assert.ok(b.blurb.en.length <= 160 && b.blurb.tr.length <= 160, b.id + ' blurb should stay short');
    assert.equal(typeof b.factory, 'function');
    assert.ok(b.group === 'classic' || b.group === 'community' || b.group === undefined, b.id + ' group');
  });
  // files in community/ say so
  PA.botFiles.filter((f) => f.startsWith('community/')).forEach((f) => {
    const bot = PA.bots.find((b) => fs.readFileSync(path.join(root, f), 'utf8').includes("id: '" + b.id + "'"));
    assert.ok(bot, f + ' registers a bot');
    assert.equal(bot.group, 'community', f + ' must set group: \'community\'');
  });
});

test('every bot plays 60 kicks on every pitch with no invalid move and no exception', () => {
  PA.bots.forEach((b) => {
    PA.rulesets.ids().forEach((rid) => {
      const rules = PA.rulesets.get(rid);
      const out = PA.probe(b.factory, rules, 'ci-' + b.id);
      assert.ok(out.ok, b.id + ' on ' + rid + ': ' + (out.error && out.error.message));
      assert.equal(out.faults, 0, b.id + ' on ' + rid + ' made invalid moves: ' + JSON.stringify(out.faultNotes && out.faultNotes[0]));
    });
  });
});

test('bots are fast: the average decision takes far less than the 50 ms budget', () => {
  PA.bots.forEach((b) => {
    const out = PA.probe(b.factory, PA.rulesets.get('classic'), 'speed');
    assert.ok(out.avgCallMs < 10, b.id + ' takes ' + out.avgCallMs + ' ms per decision');
  });
});

test('every bot is repeatable: the same seed gives the same match', () => {
  PA.bots.forEach((b) => {
    const rules = PA.rulesets.get('classic');
    const play = () => PA.engine.playMatch({
      a: { name: b.name, bot: PA.makeBot(b.factory, rules) },
      b: { name: 'Coin Flip', bot: PA.makeBot(PA.getBot('coin-flip').factory, rules) },
      rules, seed: 'repeat', shootouts: 21, log: true
    });
    const x = play(), y = play();
    delete x.avgCallMs; delete y.avgCallMs;
    assert.deepEqual(x, y, b.id);
  });
});

// A pull request check, not a security measure (the sandbox is the security measure): a
// bot has no business with the network, the page, or building code from strings.
test('bot files do not mention the network, the page or eval', () => {
  const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /\bimportScripts\b/, /\bdocument\b\s*[.[]/, /\bwindow\b\s*[.[]/,
    /\blocalStorage\b/, /\beval\s*\(/, /new\s+Function\b/, /\bimport\s*\(/, /\brequire\s*\(/, /\bprocess\b\s*\./];
  PA.botFiles.forEach((f) => {
    const code = fs.readFileSync(path.join(root, f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    banned.forEach((re) => assert.doesNotMatch(code, re, f + ' matches ' + re));
  });
});

test('bot files are self-contained: create() uses nothing from outside itself', () => {
  // create(env) is turned into text and rebuilt inside a worker, so a closure variable would be undefined there
  PA.bots.forEach((b) => {
    const rules = PA.rulesets.get('classic');
    const text = '(' + b.source + ')';
    const vm = require('node:vm');
    const ctx = vm.createContext({});          // an empty world: only the language itself exists
    const factory = vm.runInContext(text, ctx);
    assert.equal(typeof factory, 'function', b.id);
    // build and call it with the real environment: must not throw ReferenceError
    const bot = PA.makeBot(factory, rules);
    assert.equal(typeof bot.kick, 'function');
    assert.equal(typeof bot.dive, 'function');
  });
});
