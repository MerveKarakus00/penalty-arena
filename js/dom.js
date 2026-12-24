/*!
 * Penalty Arena - tiny DOM helpers
 *
 * No framework: a handful of helpers is all the interface needs. Text is always put in
 * with textContent (never innerHTML), so a bot name or a shared link cannot inject markup.
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  var PA = root.PA || (root.PA = {});
  var doc = root.document;

  // el('button', { class: 'btn', text: 'Go', on: { click: fn }, aria: { label: 'x' } }, child1, child2)
  // children: nodes, strings (text nodes), arrays of those, null/false (skipped)
  function el(tag, attrs) {
    var node = doc.createElement(tag), k;
    if (attrs) {
      for (k in attrs) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'on') { for (var ev in v) node.addEventListener(ev, v[ev]); }
        else if (k === 'data') { for (var d in v) node.setAttribute('data-' + d, v[d]); }
        else if (k === 'aria') { for (var a in v) node.setAttribute('aria-' + a, v[a]); }
        else if (k === 'style' && typeof v === 'object') { for (var s in v) node.style.setProperty(s, v[s]); }
        else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') node[k] = v;
        else node.setAttribute(k, v === true ? '' : v);
      }
    }
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }
  function append(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) { child.forEach(function (c) { append(node, c); }); return; }
    node.appendChild(typeof child === 'object' && child.nodeType ? child : doc.createTextNode(String(child)));
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }
  // empty a node and put children in it. Unlike the native append(), null, undefined and false
  // are skipped instead of being written as the words "null" or "false".
  function fill(node) {
    clear(node);
    for (var i = 1; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }
  function $(sel, scope) { return (scope || doc).querySelector(sel); }
  function $$(sel, scope) { return Array.prototype.slice.call((scope || doc).querySelectorAll(sel)); }

  // Very small, safe markup for translated paragraphs:  **bold**  `code`  [text](https://link)
  function rich(text) {
    var frag = doc.createDocumentFragment();
    var re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, last = 0, m;
    text = String(text);
    while ((m = re.exec(text))) {
      if (m.index > last) frag.appendChild(doc.createTextNode(text.slice(last, m.index)));
      if (m[1] !== undefined) frag.appendChild(el('strong', { text: m[1] }));
      else if (m[2] !== undefined) frag.appendChild(el('code', { text: m[2] }));
      else frag.appendChild(el('a', { href: m[4], target: '_blank', rel: 'noopener noreferrer', text: m[3] }));
      last = re.lastIndex;
    }
    if (last < text.length) frag.appendChild(doc.createTextNode(text.slice(last)));
    return frag;
  }

  // ---- storage: localStorage when it works, memory when it does not (private windows,
  // some file:// setups). Values are JSON.
  var memory = {};
  var store = {
    get: function (key, fallback) {
      try {
        var raw = root.localStorage.getItem('pa:' + key);
        if (raw === null) return key in memory ? memory[key] : fallback;
        return JSON.parse(raw);
      } catch (e) { return key in memory ? memory[key] : fallback; }
    },
    set: function (key, value) {
      memory[key] = value;
      try { root.localStorage.setItem('pa:' + key, JSON.stringify(value)); return true; } catch (e) { return false; }
    },
    remove: function (key) {
      delete memory[key];
      try { root.localStorage.removeItem('pa:' + key); } catch (e) { /* ignore */ }
    }
  };

  function debounce(fn, ms) {
    var t = 0;
    return function () {
      var args = arguments, self = this;
      root.clearTimeout(t);
      t = root.setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  var fmt = {
    pct: function (x, digits) { return (x * 100).toFixed(digits === undefined ? 1 : digits) + '%'; },
    num: function (x, digits) { return Number(x).toFixed(digits === undefined ? 0 : digits); },
    signed: function (x, digits) { var s = (x * 100).toFixed(digits === undefined ? 1 : digits); return (x > 0 ? '+' : '') + s; }
  };

  // bytes <-> base64url, for share links
  function toBase64Url(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return root.btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromBase64Url(text) {
    var b = String(text).replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    var bin = root.atob(b), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // How many dots a scoreboard row shows: five, and while sudden death lasts one more per round.
  function dotCount(len0, len1, over) {
    var sudden = !over && len0 >= 5 && len1 >= 5 && len0 === len1;
    return Math.max(5, Math.max(len0, len1) + (sudden ? 1 : 0));
  }

  PA.dom = { el: el, clear: clear, fill: fill, $: $, $$: $$, rich: rich, store: store, debounce: debounce, fmt: fmt, dotCount: dotCount, toBase64Url: toBase64Url, fromBase64Url: fromBase64Url };
  if (typeof module !== 'undefined' && module.exports) module.exports = PA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
