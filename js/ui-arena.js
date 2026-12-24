/*!
 * Penalty Arena - the Arena tab
 *
 * Round-robin tournaments between bots (every pair plays a long match of shootouts) and
 * a "watch a duel" stage. All bot code runs in Web Workers, see sandbox.js.
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  const PA = root.PA, D = PA.dom, el = D.el;
  PA.ui = PA.ui || {};

  PA.ui.arena = function (app) {
    const t = app.t;
    const host = D.$('#view-arena');
    const SHOOTOUTS = [21, 51, 101, 301];
    const st = {
      selected: new Set(D.store.get('arena.sel', null) || []),
      hadSaved: !!D.store.get('arena.sel', null),
      shootouts: SHOOTOUTS.indexOf(D.store.get('arena.n', 101)) >= 0 ? D.store.get('arena.n', 101) : 101,
      seed: D.store.get('arena.seed', 'arena'),
      duelA: D.store.get('duel.a', 'mind-reader'), duelB: D.store.get('duel.b', 'equilibrium'),
      sort: { key: 'points', dir: -1 }, last: null, running: false, cancelled: false
    };
    let duelScene = null, duelSeq = 0;

    const setupEl = el('div', { class: 'panel arena-setup' });
    const progressEl = el('div', { class: 'progress-line', hidden: true });
    const resultsEl = el('div', { class: 'panel results', hidden: true });
    const duelEl = el('div', { class: 'panel duel' });
    host.append(el('div', { class: 'panel intro' }, el('h2', { 'data-i18n': 'arena.title', text: t('arena.title') }), el('p', { class: 'lede', 'data-lede': '1' })),
      setupEl, progressEl, resultsEl, duelEl);
    const ledeEl = D.$('[data-lede]', host);

    // ------------------------------------------------------------------ setup
    function defaultSelection() {
      st.selected = new Set(app.bots().filter((b) => b.group !== 'mine').map((b) => b.id));
      app.bots().filter((b) => b.group === 'mine').forEach((b) => st.selected.add(b.id));
    }
    function pruneSelection() {
      const ids = new Set(app.bots().map((b) => b.id));
      st.selected.forEach((id) => { if (!ids.has(id)) st.selected.delete(id); });
    }
    function saveSelection() { D.store.set('arena.sel', Array.from(st.selected)); }

    function chip(b) {
      const on = st.selected.has(b.id);
      return el('label', { class: 'chip' + (on ? ' on' : '') },
        el('input', {
          type: 'checkbox', class: 'sr-only', checked: on,
          on: { change: (ev) => { if (ev.target.checked) st.selected.add(b.id); else st.selected.delete(b.id); saveSelection(); renderSetup(); } }
        }),
        el('span', { class: 'chip-emoji', 'aria-hidden': 'true', text: b.emoji }),
        el('span', { text: b.name }));
    }

    function renderSetup() {
      D.clear(setupEl);
      const all = app.bots();
      const groups = [['classic', 'group.classic'], ['community', 'group.community'], ['mine', 'group.mine']];
      const picks = el('div', { class: 'opt wide' },
        el('div', { class: 'opt-head' },
          el('h3', { text: t('arena.bots', { n: st.selected.size, m: all.length }) }),
          el('span', { class: 'mini-actions' },
            el('button', { type: 'button', class: 'btn tiny', on: { click: () => { all.forEach((b) => st.selected.add(b.id)); saveSelection(); renderSetup(); } } }, t('arena.all')),
            el('button', { type: 'button', class: 'btn tiny', on: { click: () => { st.selected.clear(); saveSelection(); renderSetup(); } } }, t('arena.none')))),
        groups.map((g) => {
          const list = all.filter((b) => b.group === g[0]);
          return list.length ? el('div', { class: 'chip-group' }, el('span', { class: 'chip-label', text: t(g[1]) }), el('div', { class: 'chips' }, list.map(chip))) : null;
        }));
      const pitch = el('div', { class: 'opt' }, el('h3', { text: t('pitch.label') }),
        el('div', { class: 'seg', role: 'radiogroup', 'aria-label': t('pitch.label') },
          PA.rulesets.list.map((r) => el('label', { class: 'seg-item' + (r.id === app.rulesetId ? ' on' : '') },
            el('input', { type: 'radio', name: 'arena-pitch', class: 'sr-only', checked: r.id === app.rulesetId, on: { change: () => app.setRuleset(r.id) } }),
            el('span', { text: app.pick(r.name) })))));
      const count = el('div', { class: 'opt' }, el('h3', { text: t('arena.n') }),
        el('div', { class: 'seg', role: 'radiogroup', 'aria-label': t('arena.n') },
          SHOOTOUTS.map((n) => el('label', { class: 'seg-item' + (n === st.shootouts ? ' on' : '') },
            el('input', { type: 'radio', name: 'arena-n', class: 'sr-only', checked: n === st.shootouts, on: { change: () => { st.shootouts = n; D.store.set('arena.n', n); renderSetup(); } } }),
            el('span', { text: String(n) })))),
        el('p', { class: 'hint', text: t('arena.n.hint') }));
      const seed = el('div', { class: 'opt' }, el('h3', { text: t('arena.seed') }),
        el('input', {
          type: 'text', class: 'text', value: st.seed, maxlength: '40', spellcheck: 'false', 'aria-label': t('arena.seed'),
          on: { input: (ev) => { st.seed = ev.target.value; D.store.set('arena.seed', st.seed); } }
        }),
        el('p', { class: 'hint', text: t('arena.seed.hint') }));
      const run = el('div', { class: 'setup-actions' },
        el('button', { type: 'button', class: 'btn primary big', disabled: st.running || st.selected.size < 2, on: { click: runTournament } }, t('arena.run')),
        st.running ? el('button', { type: 'button', class: 'btn big', on: { click: () => { st.cancelled = true; } } }, t('arena.cancel')) : null,
        st.selected.size < 2 ? el('span', { class: 'hint', text: t('arena.need2') }) : null);
      setupEl.append(picks, el('div', { class: 'opts-row' }, pitch, count, seed), run);
    }

    // ------------------------------------------------------------------ running
    function runTournament() {
      const chosen = app.bots().filter((b) => st.selected.has(b.id));
      if (chosen.length < 2 || st.running) return;
      st.running = true;
      st.cancelled = false;
      app.audio.unlock();
      app.audio.play('click');
      renderSetup();
      progressEl.hidden = false;
      resultsEl.hidden = true;
      const bar = el('progress', { max: '100', value: '0', 'aria-label': t('arena.progress') });
      const label = el('span', { class: 'hint', 'aria-live': 'polite' });
      D.clear(progressEl).append(bar, label);
      PA.sandbox.tournament({
        bots: chosen.map((b) => ({ id: b.id, name: b.name, entry: b.entry, factory: b.factory })),
        rulesDef: PA.rulesets.def(app.rulesetId), shootouts: st.shootouts, seed: (st.seed || 'arena'),
        isCancelled: () => st.cancelled,
        onProgress: (done, total, name) => {
          bar.max = total; bar.value = done;
          label.textContent = t('arena.progress.line', { done: done, total: total, name: name });
        }
      }).then((res) => {
        st.running = false;
        progressEl.hidden = true;
        if (st.cancelled) { renderSetup(); return; }
        st.last = { res: res, pitch: app.rulesetId, n: st.shootouts, bots: chosen };
        renderSetup();
        renderResults();
        app.audio.play('whistle');
        app.scrollTo(resultsEl);
      });
    }

    // ------------------------------------------------------------------ results
    const COLUMNS = [
      { key: 'points', label: 'col.points', title: 'col.points.t', get: (r) => r.points, show: (r) => String(r.points) },
      { key: 'record', label: 'col.record', title: 'col.record.t', get: (r) => r.wins - r.losses, show: (r) => r.wins + '-' + r.losses + '-' + r.ties },
      { key: 'winRate', label: 'col.win', title: 'col.win.t', get: (r) => r.winRate, show: (r) => D.fmt.pct(r.winRate, 1) },
      { key: 'goals', label: 'col.goals', title: 'col.goals.t', get: (r) => r.goalsFor - r.goalsAgainst, show: (r) => r.goalsFor + ':' + r.goalsAgainst },
      { key: 'kickEdge', label: 'col.kick', title: 'col.kick.t', get: (r) => r.kickEdge, show: (r) => D.fmt.signed(r.kickEdge, 1) },
      { key: 'keepEdge', label: 'col.keep', title: 'col.keep.t', get: (r) => r.keepEdge, show: (r) => D.fmt.signed(r.keepEdge, 1) }
    ];

    function renderResults() {
      const L = st.last;
      D.clear(resultsEl);
      if (!L) { resultsEl.hidden = true; return; }
      resultsEl.hidden = false;
      const res = L.res, agg = res.aggregate;
      const info = {};
      L.bots.forEach((b) => { info[b.id] = b; });
      const head = el('div', { class: 'results-head' },
        el('h3', { text: t('res.title') }),
        el('p', { class: 'hint', text: t('res.summary', { bots: res.bots.length, matches: res.matches.length, n: L.n, pitch: app.pick(PA.rulesets.def(L.pitch).name), sec: res.seconds.toFixed(1), v: D.fmt.pct(res.value, 1) }) }));
      resultsEl.appendChild(head);

      if (res.disqualified.length || res.failedMatches.length) {
        const box = el('div', { class: 'error-box' }, el('strong', { text: t('res.dq') }));
        res.disqualified.forEach((d) => box.appendChild(el('p', { text: t('res.dq.line', { name: d.name, reason: d.reason }) })));
        res.failedMatches.forEach((m) => box.appendChild(el('p', { text: t('res.failed.line', { a: m.a, b: m.b, reason: m.reason }) })));
        resultsEl.appendChild(box);
      }
      if (!agg.rows.length) { resultsEl.appendChild(el('p', { text: t('res.empty') })); return; }

      // sortable standings
      const rows = agg.rows.slice();
      const col = COLUMNS.filter((c) => c.key === st.sort.key)[0];
      rows.sort((a, b) => ((col.get(a) - col.get(b)) * st.sort.dir) || (b.points - a.points) || (a.index - b.index));
      const thead = el('tr', null,
        el('th', { scope: 'col', class: 'rank', text: '#' }),
        el('th', { scope: 'col', class: 'name', text: t('col.bot') }),
        COLUMNS.map((c) => el('th', {
          scope: 'col', class: 'num', title: t(c.title), 'aria-sort': st.sort.key === c.key ? (st.sort.dir < 0 ? 'descending' : 'ascending') : 'none'
        }, el('button', { type: 'button', class: 'sort', on: { click: () => { st.sort = { key: c.key, dir: st.sort.key === c.key ? -st.sort.dir : -1 }; renderResults(); } } },
          t(c.label), st.sort.key === c.key ? el('span', { 'aria-hidden': 'true', text: st.sort.dir < 0 ? ' \u25BE' : ' \u25B4' }) : null))));
      const body = rows.map((r, i) => {
        const b = info[r.id] || {};
        return el('tr', { class: i < 3 && st.sort.key === 'points' ? 'top top' + (i + 1) : '' },
          el('td', { class: 'rank', text: String(i + 1) }),
          el('td', { class: 'name' }, el('span', { class: 'chip-emoji', 'aria-hidden': 'true', text: b.emoji || '' }), ' ', r.name,
            r.faults ? el('span', { class: 'fault', title: t('res.faults', { n: r.faults }), text: ' \u26A0' }) : null),
          COLUMNS.map((c) => {
            const v = c.show(r);
            const cls = (c.key === 'kickEdge' || c.key === 'keepEdge') ? (c.get(r) > 0.005 ? 'pos' : (c.get(r) < -0.005 ? 'neg' : '')) : '';
            return el('td', { class: 'num ' + cls, text: v });
          }));
      });
      resultsEl.appendChild(el('div', { class: 'table-wrap' },
        el('table', { class: 'standings' }, el('caption', { class: 'sr-only', text: t('res.title') }), el('thead', null, thead), el('tbody', null, body))));
      resultsEl.appendChild(el('details', { class: 'howto' }, el('summary', { text: t('res.how') }),
        el('p', null, D.rich(t('res.how.body', { v: D.fmt.pct(res.value, 1) })))));

      // head-to-head matrix
      resultsEl.appendChild(el('h3', { class: 'matrix-title', text: t('mx.title') }));
      resultsEl.appendChild(el('p', { class: 'hint', text: t('mx.hint') }));
      resultsEl.appendChild(matrix(agg, info));
    }

    // diverging colours around 50%: warm = loses, cool = wins, grey in the middle
    function cellColor(p) {
      const x = Math.max(-1, Math.min(1, (p - 0.5) / 0.5));
      const mid = [48, 56, 92], warm = [226, 120, 60], cool = [64, 160, 235];
      const to = x < 0 ? warm : cool, k = Math.pow(Math.abs(x), 0.8);
      const c = mid.map((m, i) => Math.round(m + (to[i] - m) * k));
      const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
      return { bg: 'rgb(' + c.join(',') + ')', fg: lum > 0.55 ? '#0b1020' : '#ffffff' };
    }
    function matrix(agg, info) {
      const order = agg.rows.map((r) => r.index);
      const byIndex = {};
      agg.rows.forEach((r) => { byIndex[r.index] = r; });
      const emoji = (i) => (info[byIndex[i].id] || {}).emoji || '';
      const head = el('tr', null, el('th', { scope: 'col' }, el('span', { class: 'sr-only', text: t('mx.corner') })),
        order.map((j) => el('th', { scope: 'col', class: 'mx-col', title: byIndex[j].name, 'aria-label': byIndex[j].name, text: emoji(j) || byIndex[j].name.slice(0, 2) })));
      const body = order.map((i) => el('tr', null,
        el('th', { scope: 'row', class: 'mx-row' }, el('span', { class: 'chip-emoji', 'aria-hidden': 'true', text: emoji(i) }), ' ', byIndex[i].name),
        order.map((j) => {
          if (i === j) return el('td', { class: 'mx-cell self', text: '\u2013' });
          const p = agg.matrix[i][j];
          if (p === null || p === undefined) return el('td', { class: 'mx-cell', text: '?' });
          const c = cellColor(p);
          return el('td', {
            class: 'mx-cell', style: { background: c.bg, color: c.fg },
            title: t('mx.cell', { a: byIndex[i].name, b: byIndex[j].name, p: Math.round(p * 100) }),
            text: String(Math.round(p * 100))
          });
        })));
      return el('div', { class: 'table-wrap' }, el('table', { class: 'matrix' }, el('thead', null, head), el('tbody', null, body)));
    }

    // ------------------------------------------------------------------ duel stage
    const duelCanvas = el('canvas', { class: 'stage', width: 960, height: 540, role: 'img', 'aria-label': t('stage.aria'), 'data-i18n-aria': 'stage.aria' });
    const duelNames = [el('span', { class: 'team-name' }), el('span', { class: 'team-name' })];
    const duelDots = [el('span', { class: 'dots' }), el('span', { class: 'dots' })];
    const duelScore = [el('span', { class: 'sa', text: '0' }), el('span', { class: 'sb', text: '0' })];
    const duelTeams = [
      el('div', { class: 'team team-a' }, el('span', { class: 'swatch', 'aria-hidden': 'true' }), duelNames[0], duelDots[0]),
      el('div', { class: 'team team-b' }, el('span', { class: 'swatch', 'aria-hidden': 'true' }), duelNames[1], duelDots[1])
    ];
    const duelLine = el('p', { class: 'commentary', 'aria-live': 'polite' });
    const duelStatus = el('p', { class: 'prompt', role: 'status', 'aria-live': 'polite' });
    const duelWrap = el('div', { class: 'duel-stage', hidden: true },
      el('div', { class: 'scoreboard' }, duelTeams[0], el('div', { class: 'score', 'aria-hidden': 'true' }, duelScore[0], el('span', { class: 'sep', text: '\u2013' }), duelScore[1]), duelTeams[1]),
      el('div', { class: 'stage-wrap' }, duelCanvas), duelStatus, duelLine,
      el('div', { class: 'game-tools' }, el('button', { type: 'button', class: 'btn small', on: { click: () => { if (duelScene) duelScene.skip(); } } }, t('play.skip'))));
    let duelState = null;

    function botSelect(which) {
      const all = app.bots();
      const s = el('select', {
        class: 'select', 'aria-label': t(which === 'a' ? 'duel.a' : 'duel.b'),
        on: { change: (ev) => { st['duel' + which.toUpperCase()] = ev.target.value; D.store.set('duel.' + which, ev.target.value); } }
      }, all.map((b) => el('option', { value: b.id, text: b.emoji + ' ' + b.name, selected: b.id === st['duel' + which.toUpperCase()] })));
      return s;
    }
    function renderDuel() {
      const keep = !duelWrap.hidden;
      D.clear(duelEl);
      const all = app.bots();
      if (!all.some((b) => b.id === st.duelA)) st.duelA = all[0] ? all[0].id : '';
      if (!all.some((b) => b.id === st.duelB)) st.duelB = all[1] ? all[1].id : st.duelA;
      duelEl.append(
        el('h3', { class: 'panel-title', text: t('duel.title') }),
        el('p', { class: 'hint', text: t('duel.lede') }),
        el('div', { class: 'duel-pick' },
          el('label', null, el('span', { class: 'lbl', text: t('duel.a') }), botSelect('a')),
          el('span', { class: 'vs', 'aria-hidden': 'true', text: 'vs' }),
          el('label', null, el('span', { class: 'lbl', text: t('duel.b') }), botSelect('b')),
          el('button', { type: 'button', class: 'btn primary', on: { click: watch } }, t('duel.watch'))),
        duelWrap);
      duelWrap.hidden = !keep;
    }

    function ensureDuelScene() {
      if (duelScene) return duelScene;
      duelScene = PA.createScene(duelCanvas, { reducedMotion: app.reducedMotion, showKeys: false, onCue: onDuelCue });
      if (root.ResizeObserver) new root.ResizeObserver(() => { if (duelScene && !duelWrap.hidden) duelScene.resize(); }).observe(duelCanvas.parentNode);
      return duelScene;
    }
    const DUEL_CUES = {
      whistle: () => app.audio.play('whistle'), kick: () => app.audio.play('kick'), dive: () => app.audio.play('dive'),
      net: () => { app.audio.play('net'); duelReveal(); }, save: () => { app.audio.play('save'); app.audio.play('ahh'); duelReveal(); },
      post: () => { app.audio.play('post'); app.audio.play('groan'); duelReveal(); }, miss: () => { app.audio.play('groan'); duelReveal(); },
      cheer: () => app.audio.play('cheer')
    };
    function onDuelCue(name) { if (DUEL_CUES[name]) DUEL_CUES[name](); }

    function drawDots() {
      const d = duelState;
      const n = D.dotCount(d.dots[0].length, d.dots[1].length, d.over);
      for (let s = 0; s < 2; s++) {
        D.clear(duelDots[s]);
        for (let i = 0; i < n; i++) {
          const r = d.dots[s][i];
          duelDots[s].appendChild(el('span', { class: 'kd ' + (r ? (r === 'goal' ? 'goal' : 'no') : 'todo'), text: r ? (r === 'goal' ? '\u2713' : '\u2715') : '\u25CB' }));
        }
        duelScore[s].textContent = String(d.goals[s]);
        duelNames[s].textContent = d.names[s];
        duelTeams[s].classList.toggle('turn', d.turn === s);
      }
    }

    function watch() {
      const a = app.botById(st.duelA), b = app.botById(st.duelB);
      if (!a || !b) return;
      const my = ++duelSeq;
      app.audio.unlock();
      app.audio.play('click');
      duelWrap.hidden = false;
      const sc = ensureDuelScene();
      sc.resize();
      sc.skip();
      sc.setMode('idle');
      duelState = { names: [a.name, b.name], dots: [[], []], goals: [0, 0], turn: -1, rec: null, revealed: true, over: false };
      drawDots();
      duelStatus.textContent = t('duel.loading');
      duelLine.textContent = '';
      app.scrollTo(duelWrap);
      PA.sandbox.run([a.entry, b.entry], {
        kind: 'match', rules: app.jobRules(app.rulesetId), a: 0, b: 1, shootouts: 1, log: true,
        seed: 'duel' + Date.now().toString(36) + Math.floor(Math.random() * 1e6)
      }, { timeoutMs: 8000 }).then((out) => {
        if (my !== duelSeq) return;
        if (!out.ok) { duelStatus.textContent = t('duel.error', { message: out.error.message }); return; }
        duelState.names = out.result.names.slice();
        duelStatus.textContent = t('duel.playing');
        playLog(out.result.log, 0, my);
      });
    }

    function playLog(log, i, my) {
      if (my !== duelSeq) return;
      if (i >= log.length) {
        const last = log[log.length - 1];
        duelState.turn = -1;
        duelState.over = true;
        drawDots();
        const winner = duelState.names[last.winner];
        duelStatus.textContent = t('duel.done', { name: winner, a: last.goals[0], b: last.goals[1] });
        app.audio.play('win');
        duelScene.showBanner(t('duel.winner', { name: winner }), 'win');
        duelScene.celebrate();
        return;
      }
      const rec = log[i];
      duelState.turn = rec.kicker;
      duelState.rec = rec;
      duelState.revealed = false;
      drawDots();
      const vis = { n: 1000 + rec.n, kick: rec.kick, dive: rec.dive, result: rec.result };
      duelScene.playKick(vis, { kickerSide: rec.kicker, slow: rec.done, quick: app.prefs.fast }).then(() => {
        if (my !== duelSeq) return;
        duelReveal();
        setTimeout(() => playLog(log, i + 1, my), app.prefs.fast ? 100 : 350);
      });
    }

    function duelReveal() {
      const d = duelState;
      if (!d || d.revealed || !d.rec) return;
      d.revealed = true;
      const rec = d.rec;
      d.dots[rec.kicker].push(rec.result === 'goal' ? 'goal' : 'miss');
      d.goals = rec.goals.slice();
      drawDots();
      const v = app.verdict(rec, 1000 + rec.n);
      duelScene.showBanner(v.text, v.tone);
      duelLine.textContent = app.kickLine(rec, d.names[rec.kicker], v);
    }

    // ------------------------------------------------------------------ wiring
    function lede() { D.clear(ledeEl).appendChild(D.rich(t('arena.lede'))); }
    function refresh() { lede(); renderSetup(); renderDuel(); if (st.last) renderResults(); }
    app.onLang(refresh);
    app.onBots((change) => {
      if (change && change.added) { st.selected.add(change.added); saveSelection(); }
      pruneSelection();
      renderSetup(); renderDuel();
    });
    app.onRuleset(() => { renderSetup(); });
    if (!st.hadSaved) defaultSelection(); else pruneSelection();
    refresh();

    return {
      onShow() { if (duelScene) { duelScene.resize(); duelScene.pause(false); } },
      onHide() { if (duelScene) duelScene.pause(true); app.audio.ambient(false); }
    };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
