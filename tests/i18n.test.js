'use strict';
// Every language needs exactly the same keys as English, with the same {placeholders},
// and every text the program asks for must exist. Adding a language? Copy lang-en.js,
// translate the values, register it in index.html: these tests tell you what is missing.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
globalThis.PA = {};
const langFiles = fs.readdirSync(path.join(root, 'js')).filter((f) => /^lang-[a-z]{2,3}\.js$/.test(f));
langFiles.forEach((f) => require(path.join(root, 'js', f)));
const L = globalThis.PA.lang;
const en = L.en;

const placeholders = (s) => (String(s).match(/\{[a-zA-Z0-9_]+\}/g) || []).sort().join(',');

test('English plus at least one more language is present', () => {
  assert.ok(langFiles.length >= 2);
  assert.ok(L.en && L.tr);
  langFiles.forEach((f) => assert.ok(L[f.slice(5, -3)], f + ' registers PA.lang.' + f.slice(5, -3)));
});

test('every language has exactly the keys of English', () => {
  Object.keys(L).forEach((code) => {
    const have = new Set(Object.keys(L[code]));
    const missing = Object.keys(en).filter((k) => !have.has(k));
    const extra = Object.keys(L[code]).filter((k) => !(k in en));
    assert.deepEqual(missing, [], code + ' is missing keys');
    assert.deepEqual(extra, [], code + ' has keys English does not have');
  });
});

test('every language uses the same {placeholders} as English, for every key', () => {
  Object.keys(L).forEach((code) => {
    Object.keys(en).forEach((k) => {
      assert.equal(placeholders(L[code][k]), placeholders(en[k]), code + ' / ' + k);
    });
  });
});

test('no text is empty or left as a note to self', () => {
  Object.keys(L).forEach((code) => {
    Object.keys(L[code]).forEach((k) => {
      const v = L[code][k];
      assert.equal(typeof v, 'string', code + ' / ' + k);
      assert.ok(v.trim().length > 0, code + ' / ' + k + ' is empty');
      assert.doesNotMatch(v, /\b(TODO|FIXME|XXX|lorem)\b/i, code + ' / ' + k);
    });
  });
  // the language names shown on the buttons
  Object.keys(L).forEach((code) => assert.ok(globalThis.PA.langName[code], 'PA.langName.' + code));
});

// ---- keys used by the program
function sources() {
  const files = fs.readdirSync(path.join(root, 'js')).filter((f) => f.endsWith('.js') && !f.startsWith('lang-'))
    .map((f) => path.join(root, 'js', f));
  files.push(path.join(root, 'index.html'));
  return files.map((f) => ({ file: path.relative(root, f), text: fs.readFileSync(f, 'utf8') }));
}
// groups of keys that are built at run time ('zone.' + n, 'banner.' + kind ...)
const DYNAMIC = ['zone.', 'banner.', 'dot.', 'about.rules.', 'api.'];
const isDynamic = (k) => DYNAMIC.some((p) => k.startsWith(p));

test('every key the program asks for exists', () => {
  const used = new Map();
  sources().forEach(({ file, text }) => {
    const add = (k) => { if (!used.has(k)) used.set(k, file); };
    for (const m of text.matchAll(/\bt\(\s*'([a-z0-9_.-]+)'/g)) add(m[1]);
    for (const m of text.matchAll(/data-i18n(?:-aria|-title|-ph)?="([a-z0-9_.-]+)"/g)) add(m[1]);
    for (const m of text.matchAll(/'data-i18n(?:-aria|-title|-ph)?':\s*'([a-z0-9_.-]+)'/g)) add(m[1]);
  });
  const missing = [...used].filter(([k]) => !(k in en) && !k.endsWith('.')).map(([k, f]) => k + ' (' + f + ')');
  assert.deepEqual(missing, []);
  assert.ok(used.size > 150, 'the scan found ' + used.size + ' keys');
});

test('no text is dead: every key is used somewhere (dynamic families aside)', () => {
  const all = sources().map((s) => s.text).join('\n');
  const dead = Object.keys(en).filter((k) => !isDynamic(k) && !all.includes("'" + k + "'") && !all.includes('"' + k + '"'));
  assert.deepEqual(dead, [], 'unused keys: delete them from every language file');
});

test('dynamic key families are complete', () => {
  for (let z = 0; z < 6; z++) assert.ok(en['zone.' + z], 'zone.' + z);
  ['goal', 'saved', 'wide', 'over', 'post', 'bar'].forEach((k) => assert.ok(en['banner.' + k], 'banner.' + k));
  ['goal', 'saved', 'miss', 'todo'].forEach((k) => assert.ok(en['dot.' + k], 'dot.' + k));
  for (let r = 1; r <= 4; r++) assert.ok(en['about.rules.r' + r], 'about.rules.r' + r);
});

test('the page title and language attribute are set from the dictionaries', () => {
  Object.keys(L).forEach((code) => assert.ok(L[code]['meta.title'], code));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /<html[^>]*\blang="en"/);
  langFiles.forEach((f) => assert.ok(html.includes('js/' + f), 'index.html loads ' + f));
});
