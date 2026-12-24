'use strict';
// Keeps the promises of SECURITY.md true as the code changes: no markup from strings, no
// eval in the page, nothing loaded from the internet, and the page policy still in place.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const strip = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const jsFiles = fs.readdirSync(path.join(root, 'js')).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f);

test('the page policy denies everything by default and allows only what the page needs', () => {
  const html = read('index.html');
  const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(m, 'index.html has a Content-Security-Policy');
  const policy = m[1];
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /connect-src 'none'/);
  assert.match(policy, /worker-src blob:/);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /frame-src 'none'/);
  assert.match(policy, /base-uri 'none'/);
  assert.match(policy, /form-action 'none'/);
  // scripts only from the page's own place: no inline code, no eval, no other host
  const script = /script-src ([^;]+)/.exec(policy)[1];
  assert.equal(script.trim(), "'self' file:");
  assert.doesNotMatch(policy, /unsafe-eval|https?:|\*/, 'no eval, no remote host, no wildcard');
  assert.doesNotMatch(/script-src ([^;]+)/.exec(policy)[1], /unsafe-inline/);
});

test('the page has no inline script, inline handler or javascript: link (the policy would refuse them)', () => {
  const html = read('index.html');
  for (const m of html.matchAll(/<script\b([^>]*)>/gi)) assert.match(m[1], /\bsrc=/, 'every <script> has a src');
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, 'no inline event handlers');
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.doesNotMatch(html, /<style[\s>]/i, 'no <style> block');
});

test('nothing in the project turns a string into markup or code', () => {
  const banned = [/\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML/, /document\.write\b/, /\beval\s*\(/, /new\s+Function\b/, /setTimeout\s*\(\s*['"`]/, /setInterval\s*\(\s*['"`]/];
  jsFiles.forEach((f) => {
    const code = strip(read(f));
    banned.forEach((re) => {
      assert.doesNotMatch(code, re, f + ' must not use ' + re);
    });
  });
});

test('only the worker code mentions network functions, and only to remove them', () => {
  const net = /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/;
  jsFiles.forEach((f) => {
    if (f === 'js/runner.js') return;                // the scrub list lives here
    assert.doesNotMatch(strip(read(f)), net, f + ' must not use the network');
  });
  assert.match(read('js/runner.js'), /'fetch'/, 'the scrub list still removes fetch');
  ['fetch', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'indexedDB'].forEach((k) => {
    assert.ok(read('js/runner.js').includes("'" + k + "'"), 'scrub removes ' + k);
  });
});

test('the page loads nothing from the internet (it must work offline)', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /<script[^>]+src="(https?:)?\/\//i);
  assert.doesNotMatch(html, /<link[^>]+rel="stylesheet"[^>]+href="(https?:)?\/\//i);
  assert.doesNotMatch(html, /<img[^>]+src="https?:/i);
  const css = read('css/style.css');
  assert.doesNotMatch(css, /@import/);
  assert.doesNotMatch(css, /url\(\s*['"]?(https?:)?\/\//i);
  // every script the page names exists
  for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) assert.ok(fs.existsSync(path.join(root, m[1])), m[1]);
});

test('the sandbox scrub runs before the core and the bots in every worker script', () => {
  const PA = require('../tools/node-env.js');
  const script = PA.buildRunnerScript([{ form: 'body', code: 'function create() { return { kick() { return 0; }, dive() { return 0; } }; }' }]).script;
  const scrub = script.indexOf('indexedDB');
  const core = script.indexOf('PA.registerBot', 0) >= 0 ? script.indexOf('PA.registerBot') : script.indexOf('solveZeroSum');
  const bot = script.indexOf('function create()');
  assert.ok(scrub >= 0 && core >= 0 && bot >= 0);
  assert.ok(scrub < core && core < bot, 'order: scrub, core, bot');
  assert.ok(script.startsWith('"use strict";'));
});

test('a bot cannot use the network inside the sandbox (checked in a clean context)', () => {
  const vm = require('node:vm');
  const PA = require('../tools/node-env.js');
  const def = PA.rulesets.def('classic');
  const code = [
    'function create(env) {',
    "  var seen = [typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof importScripts, typeof indexedDB, typeof Worker].map(function (t) { return t === 'undefined' ? 'gone' : t; }).join(' ');",
    '  return { name: seen, kick() { return 0; }, dive() { return 0; } };',
    '}'
  ].join('\n');
  const built = PA.buildRunnerScript([{ form: 'body', code }]);
  // a context that pretends to be a worker: it has all the dangerous functions
  const ctx = vm.createContext({ fetch() {}, XMLHttpRequest() {}, WebSocket() {}, importScripts() {}, indexedDB: {}, Worker() {} });
  vm.runInContext(built.script, ctx, { timeout: 5000 });
  const out = JSON.parse(vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify({ kind: 'probe', rules: { id: def.id, miss: def.miss, save: def.save }, bot: 0, seed: 's' }) + '))', ctx, { timeout: 5000 }));
  assert.ok(out.ok, JSON.stringify(out.error));
  // (the name is cut at 28 characters: five of the six are visible, which is enough to tell)
  assert.equal(out.probe.info.name, 'gone gone gone gone gone gone'.slice(0, 28));
});

test('the scrub also removes what hides on a prototype above the global (as in a real worker)', () => {
  const vm = require('node:vm');
  const PA = require('../tools/node-env.js');
  // In a browser worker, fetch, importScripts, indexedDB and caches are not own properties of the
  // global object: they sit on WorkerGlobalScope.prototype. This builds the same shape: a global
  // whose prototype chain is two levels deep and carries both plain functions and accessors.
  const ctx = vm.createContext({});
  vm.runInContext([
    'var top = Object.create(Object.prototype);',
    'var mid = Object.create(top);',
    'var low = Object.create(mid);',
    'top.fetch = function () {};',
    'mid.importScripts = function () {};',
    "Object.defineProperty(mid, 'indexedDB', { get: function () { return {}; }, configurable: true });",
    "Object.defineProperty(low, 'caches', { get: function () { return {}; }, configurable: true });",
    'top.WebSocketStream = function () {};',
    'Object.setPrototypeOf(globalThis, low);',
    'globalThis.navigator = Object.create({ storage: {}, locks: {}, storageBuckets: {} });'
  ].join('\n'), ctx);
  const probe = [
    '(function () {',
    '  var found = [], names = ["fetch", "importScripts", "indexedDB", "caches", "WebSocketStream"];',
    '  var o = globalThis;',
    '  while (o && o !== Object.prototype) {',
    '    names.forEach(function (k) {',
    '      var d = Object.getOwnPropertyDescriptor(o, k);',
    '      if (d && (d.get || (d.value !== undefined && d.value !== null))) found.push(k);',
    '    });',
    '    o = Object.getPrototypeOf(o);',
    '  }',
    '  var nav = [];',
    '  ["storage", "locks", "storageBuckets"].forEach(function (k) { if (navigator[k] !== undefined) nav.push(k); });',
    '  return JSON.stringify({ found: found.sort(), nav: nav });',
    '})()'
  ].join('\n');
  const before = JSON.parse(vm.runInContext(probe, ctx));
  assert.deepEqual(before.found, ['caches', 'fetch', 'importScripts', 'indexedDB'].concat(['WebSocketStream']).sort(), 'the probe finds them before the scrub (so the test can fail)');
  assert.deepEqual(before.nav.sort(), ['locks', 'storage', 'storageBuckets']);
  const built = PA.buildRunnerScript([{ form: 'body', code: 'function create() { return { kick() { return 0; }, dive() { return 0; } }; }' }]);
  vm.runInContext(built.script, ctx, { timeout: 5000 });
  const after = JSON.parse(vm.runInContext(probe, ctx));
  assert.deepEqual(after.found, [], 'nothing is reachable up the prototype chain after the scrub');
  assert.deepEqual(after.nav, [], 'navigator.storage and friends are gone too');
});
