/*!
 * Penalty Arena - translations
 *
 * The dictionaries live in lang-en.js, lang-tr.js, ... (PA.lang.<code> = { key: text }).
 * To add a language: copy lang-en.js to lang-xx.js, translate the values, add one line
 * to the script list in index.html, and set PA.langName. The test suite checks that
 * every language has every key.
 *
 *   PA.i18n.t('play.title')
 *   PA.i18n.t('res.summary', { bots: 12 })   -> "{bots}" in the text is replaced
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  const PA = root.PA || (root.PA = {});
  PA.lang = PA.lang || {};
  PA.langName = PA.langName || {};
  const listeners = [];
  let current = 'en';

  function languages() {
    return Object.keys(PA.lang).sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a < b ? -1 : 1));
  }
  function detect() {
    const saved = PA.dom ? PA.dom.store.get('lang', null) : null;
    if (saved && PA.lang[saved]) return saved;
    const nav = String((root.navigator && (root.navigator.language || (root.navigator.languages || [])[0])) || 'en').toLowerCase();
    const short = nav.slice(0, 2);
    return PA.lang[short] ? short : 'en';
  }

  const i18n = {
    languages: languages,
    get lang() { return current; },
    init() { current = detect(); i18n.apply(); },
    set(code) {
      if (!PA.lang[code] || code === current) return;
      current = code;
      if (PA.dom) PA.dom.store.set('lang', code);
      i18n.apply();
      listeners.slice().forEach((fn) => { try { fn(code); } catch (e) { if (root.console) root.console.error(e); } });
    },
    t(key, params) {
      let s = (PA.lang[current] && PA.lang[current][key]);
      if (s === undefined) s = PA.lang.en && PA.lang.en[key];
      if (s === undefined) return key;
      if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] === undefined ? m : String(params[k])));
      return s;
    },
    // for { en: '...', tr: '...' } objects (bot blurbs, ruleset names)
    pick(obj) {
      if (!obj) return '';
      if (typeof obj === 'string') return obj;
      return obj[current] || obj.en || obj[Object.keys(obj)[0]] || '';
    },
    onChange(fn) { listeners.push(fn); },
    // translate static markup: data-i18n (text), data-i18n-aria, data-i18n-title, data-i18n-ph
    apply(scope) {
      const doc = root.document;
      if (!doc) return;
      scope = scope || doc;
      doc.documentElement.lang = current;
      const each = (attr, fn) => Array.prototype.forEach.call(scope.querySelectorAll('[' + attr + ']'), (n) => fn(n, i18n.t(n.getAttribute(attr))));
      each('data-i18n', (n, s) => { n.textContent = s; });
      each('data-i18n-aria', (n, s) => { n.setAttribute('aria-label', s); });
      each('data-i18n-title', (n, s) => { n.setAttribute('title', s); });
      each('data-i18n-ph', (n, s) => { n.setAttribute('placeholder', s); });
      if (scope === doc) doc.title = i18n.t('meta.title');
    }
  };
  PA.i18n = i18n;
  if (typeof module !== 'undefined' && module.exports) module.exports = PA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
