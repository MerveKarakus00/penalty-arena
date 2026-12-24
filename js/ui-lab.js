/*!
 * Penalty Arena - the Bot Lab
 *
 * A code editor, a checker, a "test against everyone" button and a share link. Your code
 * is never run on the page itself: every button below sends it to a Web Worker.
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  const PA = root.PA, D = PA.dom, el = D.el;
  PA.ui = PA.ui || {};

  PA.ui.lab = function (app) {
    const t = app.t;
    const host = D.$('#view-lab');
    const MAX_CODE = 40000;
    let busy = false, undo = null, lastProbe = null, sharedNote = false;

    // ------------------------------------------------------------------ layout
    const ledeEl = el('p', { class: 'lede' });
    const noteEl = el('div', { class: 'banner warn', hidden: true });
    const tplSelect = el('select', { class: 'select', 'aria-label': t('lab.template'), on: { change: onTemplate } });
    const textarea = el('textarea', {
      class: 'code', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', wrap: 'off',
      'aria-label': t('lab.code.aria'), 'aria-describedby': 'lab-tabhint', maxlength: String(MAX_CODE)
    });
    const gutter = el('div', { class: 'gutter', 'aria-hidden': 'true' });
    const fileInput = el('input', { type: 'file', accept: '.js,.txt,text/javascript,text/plain', class: 'sr-only', tabindex: '-1', on: { change: onFile } });
    const btnCheck = el('button', { type: 'button', class: 'btn primary', on: { click: check } }, t('lab.check'));
    const btnTest = el('button', { type: 'button', class: 'btn', on: { click: testAll } }, t('lab.test'));
    const btnAdd = el('button', { type: 'button', class: 'btn', on: { click: () => addBot(false) } }, t('lab.add'));
    const btnPlay = el('button', { type: 'button', class: 'btn', on: { click: () => addBot(true) } }, t('lab.play'));
    const btnShare = el('button', { type: 'button', class: 'btn', on: { click: share } }, t('lab.share'));
    const shareBox = el('div', { class: 'share-box', hidden: true });
    const consoleEl = el('div', { class: 'console', role: 'log', 'aria-live': 'polite' });
    const versusEl = el('div', { class: 'versus' });
    const savedEl = el('div', { class: 'saved-bots' });
    const apiEl = el('details', { class: 'panel api' });

    const toolbar = el('div', { class: 'editor-toolbar' },
      el('label', { class: 'tool-label' }, el('span', { text: t('lab.template') }), tplSelect),
      el('button', { type: 'button', class: 'btn small', on: { click: () => fileInput.click() } }, t('lab.load')),
      el('button', { type: 'button', class: 'btn small', on: { click: download } }, t('lab.download')),
      el('button', { type: 'button', class: 'btn small', on: { click: copyCode } }, t('lab.copy')),
      fileInput);
    const editorPanel = el('div', { class: 'panel editor-panel' },
      toolbar,
      el('div', { class: 'editor' }, gutter, textarea),
      el('p', { class: 'hint', id: 'lab-tabhint', text: t('lab.tabhint') }),
      el('div', { class: 'editor-actions' }, btnCheck, btnTest, btnAdd, btnPlay, btnShare),
      shareBox);
    const outputPanel = el('div', { class: 'panel output-panel' },
      el('h3', { class: 'panel-title', text: t('lab.output') }), consoleEl, versusEl);
    host.append(el('div', { class: 'panel intro' }, el('h2', { text: t('lab.title'), 'data-i18n': 'lab.title' }), ledeEl),
      noteEl,
      el('div', { class: 'lab-grid' }, editorPanel, outputPanel),
      el('div', { class: 'panel' }, el('h3', { class: 'panel-title', text: t('lab.saved') }), savedEl),
      apiEl);

    // ------------------------------------------------------------------ editor
    function lineCount() { return Math.min(4000, textarea.value.split('\n').length); }
    function drawGutter(errLine) {
      const n = lineCount();
      D.clear(gutter);
      const frag = root.document.createDocumentFragment();
      for (let i = 1; i <= n; i++) frag.appendChild(el('div', { class: i === errLine ? 'ln err' : 'ln', text: String(i) }));
      gutter.appendChild(frag);
      gutter.scrollTop = textarea.scrollTop;
    }
    const saveCode = D.debounce(() => D.store.set('lab.code', textarea.value), 400);
    textarea.addEventListener('input', () => { drawGutter(0); saveCode(); });
    textarea.addEventListener('scroll', () => { gutter.scrollTop = textarea.scrollTop; });
    let escapeArmed = false;
    textarea.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { escapeArmed = true; return; }
      if (ev.key === 'Tab' && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !escapeArmed) {
        ev.preventDefault();
        const s = textarea.selectionStart, e = textarea.selectionEnd, v = textarea.value;
        if (ev.shiftKey) {
          // un-indent the current line
          const ls = v.lastIndexOf('\n', s - 1) + 1;
          if (v.slice(ls, ls + 2) === '  ') {
            textarea.value = v.slice(0, ls) + v.slice(ls + 2);
            textarea.selectionStart = Math.max(ls, s - 2); textarea.selectionEnd = Math.max(ls, e - 2);
          }
        } else {
          textarea.value = v.slice(0, s) + '  ' + v.slice(e);
          textarea.selectionStart = textarea.selectionEnd = s + 2;
        }
        drawGutter(0); saveCode();
      } else if (ev.key !== 'Tab') escapeArmed = false;
    });
    textarea.addEventListener('blur', () => { escapeArmed = false; });

    function setCode(code, keepUndo) {
      if (keepUndo !== false && textarea.value.trim() && textarea.value !== code) undo = textarea.value;
      textarea.value = code;
      drawGutter(0);
      D.store.set('lab.code', code);
    }

    function renderTemplates() {
      D.clear(tplSelect);
      tplSelect.appendChild(el('option', { value: '', text: t('lab.template.pick'), selected: true }));
      PA.templates.forEach((tp) => tplSelect.appendChild(el('option', { value: tp.id, text: app.pick(tp.name) })));
    }
    function onTemplate() {
      const id = tplSelect.value;
      tplSelect.value = '';
      const tp = PA.templates.filter((x) => x.id === id)[0];
      if (!tp) return;
      const changed = textarea.value.trim() && textarea.value !== tp.code;
      setCode(tp.code);
      lastProbe = null;
      consoleOut([]);
      if (changed && undo) app.toast(t('lab.replaced'), { label: t('lab.undo'), fn: () => { if (undo !== null) { setCode(undo, false); undo = null; } } });
    }
    function onFile(ev) {
      const f = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!f) return;
      if (f.size > MAX_CODE) return app.toast(t('lab.toobig'));
      const r = new root.FileReader();
      r.onload = () => { setCode(String(r.result)); app.toast(t('lab.loaded', { name: f.name })); };
      r.readAsText(f);
    }
    function copyCode() { copyText(textarea.value).then((ok) => app.toast(t(ok ? 'lab.copied' : 'lab.copyfail'))); }
    function download() {
      const name = (lastProbe && lastProbe.info ? slug(lastProbe.info.name) : 'my-bot') + '.js';
      const url = root.URL.createObjectURL(new Blob([textarea.value], { type: 'text/javascript' }));
      const a = el('a', { href: url, download: name });
      root.document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => root.URL.revokeObjectURL(url), 2000);
    }
    function copyText(text) {
      if (root.navigator.clipboard && root.navigator.clipboard.writeText) {
        return root.navigator.clipboard.writeText(text).then(() => true, () => fallbackCopy(text));
      }
      return Promise.resolve(fallbackCopy(text));
    }
    function fallbackCopy(text) {
      const ta = el('textarea', { style: { position: 'fixed', top: '0', left: '-9999px' }, 'aria-hidden': 'true' });
      ta.value = text; root.document.body.appendChild(ta); ta.select();
      let ok = false;
      try { ok = root.document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      return ok;
    }
    function slug(s) {
      return String(s || 'my-bot').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'my-bot';
    }

    // ------------------------------------------------------------------ console
    function consoleOut(lines) {
      D.clear(consoleEl);
      if (!lines.length) { consoleEl.appendChild(el('p', { class: 'hint', text: t('lab.console.empty') })); return; }
      lines.forEach((l) => consoleEl.appendChild(el('div', { class: 'cl ' + l.kind }, el('span', { class: 'cl-mark', 'aria-hidden': 'true', text: l.kind === 'ok' ? '\u2713' : (l.kind === 'err' ? '\u2715' : (l.kind === 'warn' ? '!' : '\u203A')) }), el('span', { text: l.text }))));
    }

    function describeError(err) {
      const where = err.line ? t('lab.line', { n: err.line }) + ': ' : '';
      let msg = err.message || '?';
      if (err.phase === 'timeout') msg = t('lab.timeout');
      else if (err.phase === 'unsupported') msg = t('lab.noworkers');
      return { text: where + msg, line: err.line || 0 };
    }

    function logLines(logs) {
      return (logs || []).map((x) => ({ kind: /^(error|warn): /.test(x) ? 'warn' : 'log', text: x }));
    }

    // ------------------------------------------------------------------ actions
    function setBusy(v) {
      busy = v;
      [btnCheck, btnTest, btnAdd, btnPlay].forEach((b) => { b.disabled = v; });
    }
    function entry() { return { form: 'body', code: textarea.value }; }

    function runProbe() {
      return PA.sandbox.run([entry()], { kind: 'probe', rules: app.jobRules(app.rulesetId), bot: 0, seed: 'lab' }, { timeoutMs: 6000 });
    }

    // Returns a promise of the probe info when the bot is usable (and prints errors otherwise).
    function check() {
      if (busy) return Promise.resolve(null);
      app.audio.unlock();
      app.audio.play('click');
      if (!textarea.value.trim()) { consoleOut([{ kind: 'err', text: t('lab.empty') }]); return Promise.resolve(null); }
      setBusy(true);
      drawGutter(0);
      consoleOut([{ kind: 'log', text: t('lab.checking') }]);
      return runProbe().then((out) => {
        setBusy(false);
        lastProbe = null;
        if (!out.ok) {
          const d = describeError(out.error);
          drawGutter(d.line);
          if (d.line) jumpToLine(d.line);
          consoleOut([{ kind: 'err', text: d.text }].concat(logLines(out.error.logs)));
          return null;
        }
        const p = out.probe;
        if (!p.ok) {
          const d = describeError(p.error);
          drawGutter(d.line);
          if (d.line) jumpToLine(d.line);
          consoleOut([{ kind: 'err', text: d.text }].concat(logLines(out.logs)));
          return null;
        }
        lastProbe = p;
        const lines = [{ kind: 'ok', text: t('lab.ok', { name: p.info.name, author: p.info.author || t('lab.anon') }) }];
        if (p.warnings.indexOf('no_kick') >= 0) lines.push({ kind: 'warn', text: t('lab.nokick') });
        if (p.warnings.indexOf('no_dive') >= 0) lines.push({ kind: 'warn', text: t('lab.nodive') });
        if (p.faults) {
          const note = p.faultNotes && p.faultNotes[0];
          const m = note && /bot code, line (\d+)/.exec(note.message);
          lines.push({ kind: 'warn', text: t('lab.faults', { n: p.faults, message: note ? firstLine(note.message) + (m ? ' (' + t('lab.line', { n: m[1] }) + ')' : '') : '' }) });
          if (m) { drawGutter(+m[1]); jumpToLine(+m[1]); }
        }
        lines.push({ kind: 'log', text: t('lab.speed', { ms: p.avgCallMs.toFixed(3) }) });
        consoleOut(lines.concat(logLines(out.logs)));
        return p;
      });
    }
    function firstLine(s) { return String(s || '').split('\n')[0].slice(0, 200); }
    function jumpToLine(n) {
      const lh = parseFloat(root.getComputedStyle(textarea).lineHeight) || 20;
      textarea.scrollTop = Math.max(0, (n - 3) * lh);
      gutter.scrollTop = textarea.scrollTop;
    }

    // play my bot against every bot of the arena
    function testAll() {
      if (busy) return;
      check().then((p) => {
        if (!p) return;
        const opponents = app.bots().filter((b) => b.group !== 'mine');
        const rules = app.jobRules(app.rulesetId);
        const value = PA.equilibrium(PA.makeRules(rules)).value;
        const N = 101;
        setBusy(true);
        let done = 0;
        const results = [];
        const bar = el('progress', { max: String(opponents.length), value: '0', 'aria-label': t('arena.progress') });
        D.clear(versusEl).append(bar);
        const queue = opponents.slice();
        let failed = null, active = 0;
        const hist = [0, 0, 0, 0, 0, 0], dhist = [0, 0, 0, 0, 0, 0];
        const workers = Math.max(1, Math.min(3, ((root.navigator && root.navigator.hardwareConcurrency) || 2) - 1));
        function pump() {
          if (failed || (!queue.length && !active)) return finish();
          while (!failed && queue.length && active < workers) {
            const opp = queue.shift();
            active++;
            PA.sandbox.run([entry(), opp.entry], { kind: 'match', rules: rules, a: 0, b: 1, shootouts: N, seed: 'lab:' + opp.id }, { timeoutMs: 15000 + N * 40 }).then((out) => {
              active--; done++; bar.value = String(done);
              if (!out.ok) failed = failed || out.error;
              else {
                const r = out.result;
                for (let z = 0; z < 6; z++) { hist[z] += r.kickHist[0][z]; dhist[z] += r.diveHist[0][z]; }
                results.push({
                  opp: opp, win: r.wins[0] / N, faults: r.faults[0],
                  kickEdge: r.goals[0] / r.kicks[0] - value, keepEdge: value - r.goals[1] / r.kicks[1]
                });
              }
              pump();
            });
          }
        }
        function finish() {
          setBusy(false);
          if (failed) {
            const d = describeError(failed);
            drawGutter(d.line);
            consoleOut([{ kind: 'err', text: d.text }].concat(logLines(failed.logs)));
            D.clear(versusEl);
            return;
          }
          renderVersus(results, hist, dhist);
        }
        pump();
      });
    }

    function renderVersus(results, hist, dhist) {
      results.sort((a, b) => b.win - a.win);
      const beaten = results.filter((r) => r.win > 0.5).length;
      const faults = results.reduce((s, r) => s + r.faults, 0);
      D.fill(versusEl,
        el('h4', { text: t('lab.versus.title') }),
        el('p', { class: beaten * 2 >= results.length ? 'good' : 'hint', text: t('lab.versus.sum', { n: beaten, m: results.length }) }),
        faults ? el('p', { class: 'warn-text', text: t('lab.versus.faults', { n: faults }) }) : null,
        el('div', { class: 'table-wrap' }, el('table', { class: 'standings compact' },
          el('thead', null, el('tr', null, el('th', { scope: 'col', class: 'name', text: t('col.bot') }), el('th', { scope: 'col', class: 'num', text: t('col.win') }),
            el('th', { scope: 'col', class: 'num', title: t('col.kick.t'), text: t('col.kick') }), el('th', { scope: 'col', class: 'num', title: t('col.keep.t'), text: t('col.keep') }))),
          el('tbody', null, results.map((r) => el('tr', null,
            el('td', { class: 'name' }, el('span', { class: 'chip-emoji', 'aria-hidden': 'true', text: r.opp.emoji }), ' ', r.opp.name),
            el('td', { class: 'num ' + (r.win > 0.5 ? 'pos' : (r.win < 0.5 ? 'neg' : '')), text: (r.win > 0.5 ? '\u2713 ' : (r.win < 0.5 ? '\u2715 ' : '')) + D.fmt.pct(r.win, 0) }),
            el('td', { class: 'num', text: D.fmt.signed(r.kickEdge, 1) }),
            el('td', { class: 'num', text: D.fmt.signed(r.keepEdge, 1) })))))),
        el('div', { class: 'tend-grids' }, app.heatBlock(t('tend.kicks'), hist), app.heatBlock(t('tend.dives'), dhist)),
        el('p', { class: 'hint', text: t('lab.versus.hint') }));
    }

    function addBot(playNow) {
      if (busy) return;
      check().then((p) => {
        if (!p) return;
        const meta = app.addCustomBot({ name: p.info.name, author: p.info.author, description: p.info.description, code: textarea.value });
        renderSaved();
        if (playNow) {
          app.go('play');
          app.ui.play.select(meta.id);
          app.ui.play.startWith(meta.id);
        } else {
          app.toast(t('lab.added', { name: meta.name }));
          app.audio.play('win');
        }
      });
    }

    function renderSaved() {
      D.clear(savedEl);
      const mine = app.bots().filter((b) => b.group === 'mine');
      if (!mine.length) { savedEl.appendChild(el('p', { class: 'hint', text: t('lab.saved.none') })); return; }
      mine.forEach((b) => savedEl.appendChild(el('div', { class: 'saved-row' },
        el('span', { class: 'chip-emoji', 'aria-hidden': 'true', text: b.emoji }),
        el('strong', { text: b.name }),
        el('span', { class: 'hint', text: b.author ? t('lab.by', { name: b.author }) : '' }),
        el('span', { class: 'mini-actions' },
          el('button', { type: 'button', class: 'btn tiny', on: { click: () => { setCode(b.entry.code); lastProbe = null; consoleOut([]); app.toast(t('lab.loaded', { name: b.name })); } } }, t('lab.edit')),
          el('button', { type: 'button', class: 'btn tiny', on: { click: () => { app.go('play'); app.ui.play.select(b.id); app.ui.play.startWith(b.id); } } }, t('lab.play.short')),
          el('button', { type: 'button', class: 'btn tiny danger', on: { click: () => { app.removeCustomBot(b.id); renderSaved(); app.toast(t('lab.removed', { name: b.name })); } } }, t('lab.remove'))))));
    }

    // ------------------------------------------------------------------ share links
    function deflate(bytes) {
      if (typeof root.CompressionStream !== 'function') return Promise.resolve(null);
      const cs = new root.CompressionStream('deflate-raw');
      const w = cs.writable.getWriter();
      w.write(bytes); w.close();
      return new root.Response(cs.readable).arrayBuffer().then((b) => new Uint8Array(b), () => null);
    }
    // inflate with a size cap, so that a tiny link can never become a huge string
    function inflateCapped(bytes, cap) {
      if (typeof root.DecompressionStream !== 'function') return Promise.reject(new Error('no DecompressionStream'));
      const ds = new root.DecompressionStream('deflate-raw');
      const w = ds.writable.getWriter();
      w.write(bytes).catch(() => {}); w.close().catch(() => {});
      const reader = ds.readable.getReader();
      const chunks = []; let total = 0;
      function pull() {
        return reader.read().then((r) => {
          if (r.done) return chunks;
          total += r.value.length;
          if (total > cap) { reader.cancel().catch(() => {}); throw new Error('too big'); }
          chunks.push(r.value);
          return pull();
        });
      }
      return pull().then((parts) => {
        const out = new Uint8Array(total); let o = 0;
        parts.forEach((p) => { out.set(p, o); o += p.length; });
        return out;
      });
    }

    function encodeShare(code) {
      const raw = new root.TextEncoder().encode(code);
      return deflate(raw).then((z) => (z && z.length < raw.length ? '2' + D.toBase64Url(z) : '1' + D.toBase64Url(raw)));
    }
    function decodeShare(payload) {
      const v = payload.charAt(0), body = payload.slice(1);
      let bytes;
      try { bytes = D.fromBase64Url(body); } catch (e) { return Promise.reject(new Error('bad link')); }
      const done = (b) => new root.TextDecoder('utf-8', { fatal: false }).decode(b);
      if (v === '1') return bytes.length > MAX_CODE ? Promise.reject(new Error('too big')) : Promise.resolve(done(bytes));
      if (v === '2') return inflateCapped(bytes, MAX_CODE).then(done);
      return Promise.reject(new Error('bad link'));
    }

    function share() {
      const code = textarea.value;
      if (!code.trim()) return;
      app.audio.play('click');
      encodeShare(code).then((payload) => {
        const base = String(root.location.href).split('#')[0];
        const url = base + '#bot=' + payload;
        const input = el('input', { type: 'text', class: 'text', readonly: true, value: url, 'aria-label': t('lab.share.link'), on: { focus: (ev) => ev.target.select() } });
        D.clear(shareBox).append(
          el('label', { class: 'tool-label' }, el('span', { text: t('lab.share.link') }), input),
          el('div', { class: 'share-actions' },
            el('button', { type: 'button', class: 'btn small primary', on: { click: () => copyText(url).then((ok) => app.toast(t(ok ? 'lab.copied' : 'lab.copyfail'))) } }, t('lab.share.copy')),
            el('span', { class: 'hint', text: t('lab.share.len', { n: url.length }) + (url.length > 6000 ? ' ' + t('lab.share.long') : '') })),
          el('p', { class: 'hint', text: t('lab.share.note') }));
        shareBox.hidden = false;
        input.focus(); input.select();
      });
    }

    // a link like  ...#bot=2xxxx  arrives: show the code, run NOTHING
    function loadShared(payload) {
      return decodeShare(payload).then((code) => {
        if (!code.trim()) throw new Error('empty');
        setCode(code);
        lastProbe = null;
        consoleOut([]);
        noteEl.hidden = false;
        sharedNote = true;
        noteEl.textContent = t('lab.shared.note');
        return true;
      }, () => {
        app.toast(t('lab.shared.bad'));
        return false;
      });
    }

    // ------------------------------------------------------------------ reference
    function renderApi() {
      const open = apiEl.open;
      D.clear(apiEl);
      apiEl.append(el('summary', { text: t('api.title') }),
        el('div', { class: 'api-body' },
          el('p', null, D.rich(t('api.p1'))),
          el('pre', { class: 'snippet' }, el('code', { text: 'function create(env) {\n  return {\n    name: \'Name\', author: \'You\', description: \'One line\',\n    kick(ctx) { return 0; },   // 0..5\n    dive(ctx) { return 5; }    // 0..5\n  };\n}' })),
          el('h4', { text: t('api.ctx') }),
          el('ul', { class: 'api-list' }, ['role', 'rng', 'history', 'mine', 'theirs', 'score', 'last', 'env'].map((k) => el('li', null, D.rich(t('api.' + k))))),
          el('p', null, D.rich(t('api.p2'))),
          el('p', null, D.rich(t('api.p3')))));
      apiEl.open = open;
    }

    // ------------------------------------------------------------------ wiring
    function relabel() {
      ledeEl.replaceChildren(D.rich(t('lab.lede')));
      btnCheck.textContent = t('lab.check'); btnTest.textContent = t('lab.test');
      btnAdd.textContent = t('lab.add'); btnPlay.textContent = t('lab.play'); btnShare.textContent = t('lab.share');
      textarea.setAttribute('aria-label', t('lab.code.aria'));
      D.$('#lab-tabhint', host).textContent = t('lab.tabhint');
      const labels = D.$$('.editor-toolbar .btn', host), keys = ['lab.load', 'lab.download', 'lab.copy'];
      labels.forEach((b, i) => { if (keys[i]) b.textContent = t(keys[i]); });
      D.$('.tool-label span', toolbar).textContent = t('lab.template');
      D.$('.output-panel .panel-title', host).textContent = t('lab.output');
      renderTemplates(); renderSaved(); renderApi();
      if (sharedNote) noteEl.textContent = t('lab.shared.note');
      if (!consoleEl.firstChild || consoleEl.querySelector('.hint')) consoleOut([]);
    }
    app.onLang(relabel);
    app.onBots(renderSaved);
    app.onRuleset(() => { lastProbe = null; });

    const initial = D.store.get('lab.code', null);
    textarea.value = initial && initial.trim() ? initial : PA.templates[0].code;
    drawGutter(0);
    relabel();

    return {
      onShow() { drawGutter(0); },
      onHide() {},
      loadShared: loadShared
    };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
