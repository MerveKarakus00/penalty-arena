/*!
 * Penalty Arena - the Play tab
 *
 * You against one bot. Setup screen (opponent, pitch, who kicks first), then the
 * stadium. The bot runs in a Web Worker (see sandbox.js); this file only asks it for
 * the next kick and tells the scene what happened.
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  const PA = root.PA, D = PA.dom, el = D.el;
  PA.ui = PA.ui || {};

  PA.ui.play = function (app) {
    const t = app.t;
    const host = D.$('#view-play');
    const sel = { bot: D.store.get('play.bot', 'coin-flip'), first: D.store.get('play.first', 0) === 1 ? 1 : 0 };
    const KEYS = { q: 0, w: 1, e: 2, a: 3, s: 4, d: 5, 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5 };
    const ARROWS = ['\u2196', '\u2191', '\u2197', '\u2199', '\u2193', '\u2198'];
    let game = null, gameSeq = 0, scene = null;
    const setupEl = el('div', { class: 'play-setup' });
    const gameEl = el('div', { class: 'play-game', hidden: true });
    host.appendChild(setupEl);
    host.appendChild(gameEl);

    // ------------------------------------------------------------------ game view skeleton
    const nameEl = [el('span', { class: 'team-name' }), el('span', { class: 'team-name' })];
    const dotsEl = [el('span', { class: 'dots' }), el('span', { class: 'dots' })];
    const scoreEl = [el('span', { class: 'sa', text: '0' }), el('span', { class: 'sb', text: '0' })];
    const teamEl = [
      el('div', { class: 'team team-a' }, el('span', { class: 'swatch', 'aria-hidden': 'true' }), nameEl[0], dotsEl[0]),
      el('div', { class: 'team team-b' }, el('span', { class: 'swatch', 'aria-hidden': 'true' }), nameEl[1], dotsEl[1])
    ];
    const subtitleEl = el('div', { class: 'subtitle' });
    const scoreboard = el('div', { class: 'scoreboard' }, teamEl[0],
      el('div', { class: 'score', 'aria-hidden': 'true' }, scoreEl[0], el('span', { class: 'sep', text: '\u2013' }), scoreEl[1]), teamEl[1]);
    const canvas = el('canvas', { class: 'stage', width: 960, height: 540, role: 'img', 'data-i18n-aria': 'stage.aria', 'aria-label': t('stage.aria') });
    const promptEl = el('p', { class: 'prompt', role: 'status', 'aria-live': 'polite' });
    const commentEl = el('p', { class: 'commentary', 'aria-live': 'polite' });
    const noticeEl = el('p', { class: 'notice', hidden: true });
    const pad = el('div', { class: 'pad', role: 'group', 'data-i18n-aria': 'pad.aria', 'aria-label': t('pad.aria') });
    const padBtns = [];
    for (let z = 0; z < 6; z++) {
      const b = el('button', { type: 'button', class: 'pad-btn', disabled: true, on: { click: () => choose(z) } },
        el('span', { class: 'arrow', 'aria-hidden': 'true', text: ARROWS[z] }),
        el('span', { class: 'zone-name', 'data-zone': z, text: t('zone.' + z) }),
        el('kbd', { 'aria-hidden': 'true', text: 'QWEASD'[z] }));
      padBtns.push(b);
      pad.appendChild(b);
    }
    const speedBtn = el('button', { type: 'button', class: 'btn small', 'aria-pressed': 'false', on: { click: toggleSpeed } });
    const skipBtn = el('button', { type: 'button', class: 'btn small', 'data-i18n': 'play.skip', text: t('play.skip'), on: { click: () => skip() } });
    const quitBtn = el('button', { type: 'button', class: 'btn small ghost', 'data-i18n': 'play.quit', text: t('play.quit'), on: { click: () => quit() } });
    const tools = el('div', { class: 'game-tools' }, speedBtn, skipBtn, quitBtn);
    const resultEl = el('div', { class: 'result', hidden: true });
    gameEl.append(scoreboard, subtitleEl,
      el('div', { class: 'stage-wrap' }, canvas),
      promptEl, commentEl, noticeEl, pad, tools, resultEl);

    function toggleSpeed() {
      app.prefs.fast = !app.prefs.fast;
      D.store.set('fast', app.prefs.fast);
      renderSpeed();
    }
    function renderSpeed() {
      speedBtn.textContent = t(app.prefs.fast ? 'play.fast.on' : 'play.fast.off');
      speedBtn.setAttribute('aria-pressed', app.prefs.fast ? 'true' : 'false');
    }

    // ------------------------------------------------------------------ setup view
    function stars(n) {
      let s = '';
      for (let i = 1; i <= 5; i++) s += i <= n ? '\u2605' : '\u2606';
      return s;
    }

    function botCard(b) {
      const rec = app.trophies[b.id];
      const input = el('input', {
        type: 'radio', name: 'opponent', value: b.id, class: 'sr-only', checked: b.id === sel.bot,
        on: { change: () => { sel.bot = b.id; D.store.set('play.bot', b.id); markSelected(); } }
      });
      return el('label', { class: 'bot-card' + (b.id === sel.bot ? ' selected' : ''), data: { id: b.id } },
        input,
        el('span', { class: 'bot-emoji', 'aria-hidden': 'true', text: b.emoji }),
        el('span', { class: 'bot-main' },
          el('span', { class: 'bot-name', text: b.name }),
          b.level ? el('span', { class: 'bot-level', title: t('level.title', { n: b.level }), 'aria-label': t('level.title', { n: b.level }), text: stars(b.level) })
            : el('span', { class: 'bot-tag', text: t('bot.mine') }),
          el('span', { class: 'bot-blurb', text: app.pick(b.blurb) || b.description || '' })),
        rec && rec.w ? el('span', { class: 'bot-trophy', title: t('trophy.title', { w: rec.w, l: rec.l || 0 }), 'aria-label': t('trophy.title', { w: rec.w, l: rec.l || 0 }), text: '\u2605' }) : null);
    }
    function markSelected() {
      D.$$('.bot-card', setupEl).forEach((c) => c.classList.toggle('selected', c.dataset.id === sel.bot));
    }

    function renderSetup() {
      D.clear(setupEl);
      const all = app.bots();
      if (!all.some((b) => b.id === sel.bot) && all.length) sel.bot = all[0].id;
      const groups = [['classic', 'group.classic'], ['community', 'group.community'], ['mine', 'group.mine']];
      const cols = [];
      groups.forEach((g) => {
        const list = all.filter((b) => b.group === g[0]);
        if (!list.length) return;
        cols.push(el('section', { class: 'bot-group' },
          el('h3', { text: t(g[1]) }),
          el('div', { class: 'bot-grid' }, list.map(botCard))));
      });
      const rulesetBox = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': t('pitch.label') },
        PA.rulesets.list.map((r) => el('label', { class: 'seg-item' + (r.id === app.rulesetId ? ' on' : '') },
          el('input', { type: 'radio', name: 'pitch', value: r.id, class: 'sr-only', checked: r.id === app.rulesetId, on: { change: () => app.setRuleset(r.id) } }),
          el('span', { text: app.pick(r.name) }))));
      const rulesetBlurb = el('p', { class: 'hint', text: app.pick(PA.rulesets.def(app.rulesetId).blurb) });
      const firstBox = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': t('first.label') },
        [[0, 'first.you'], [1, 'first.bot']].map((o) => el('label', { class: 'seg-item' + (sel.first === o[0] ? ' on' : '') },
          el('input', {
            type: 'radio', name: 'first', value: o[0], class: 'sr-only', checked: sel.first === o[0],
            on: { change: () => { sel.first = o[0]; D.store.set('play.first', o[0]); renderSetup(); } }
          }),
          el('span', { text: t(o[1]) }))));
      setupEl.append(
        el('div', { class: 'panel intro' },
          el('h2', { text: t('play.title') }),
          el('p', { class: 'lede' }, D.rich(t('play.lede')))),
        el('div', { class: 'panel options' },
          el('div', { class: 'opt' }, el('h3', { text: t('pitch.label') }), rulesetBox, rulesetBlurb),
          el('div', { class: 'opt' }, el('h3', { text: t('first.label') }), firstBox, el('p', { class: 'hint', text: t('first.hint') }))),
        el('div', { class: 'panel' }, el('h3', { class: 'panel-title', text: t('play.pick') }), cols),
        el('div', { class: 'setup-actions' },
          el('button', { type: 'button', class: 'btn primary big', on: { click: () => start(sel.bot) } }, t('play.start')),
          el('button', { type: 'button', class: 'btn big', on: { click: randomOpponent } }, t('play.random'))),
        el('p', { class: 'hint center', text: t('play.memory') }));
    }
    function randomOpponent() {
      const all = app.bots();
      if (!all.length) return;
      const pick = all[Math.floor(Math.random() * all.length)];
      sel.bot = pick.id;
      start(pick.id);
    }

    // ------------------------------------------------------------------ the game
    function ensureScene() {
      if (scene) return scene;
      scene = PA.createScene(canvas, { reducedMotion: app.reducedMotion, onCue: onCue });
      canvas.addEventListener('click', () => { if (game && game.phase === 'anim') skip(); });
      if (root.ResizeObserver) new root.ResizeObserver(() => { if (scene && !gameEl.hidden) scene.resize(); }).observe(canvas.parentNode);
      return scene;
    }

    const CUES = {
      whistle: () => app.audio.play('whistle'),
      run: () => app.audio.hush(true),
      kick: () => { app.audio.play('kick'); app.audio.hush(false); },
      dive: () => app.audio.play('dive'),
      net: () => { app.audio.play('net'); reveal(); },
      save: () => { app.audio.play('save'); app.audio.play('ahh'); reveal(); },
      post: () => { app.audio.play('post'); app.audio.play('groan'); reveal(); },
      miss: () => { app.audio.play('groan'); reveal(); },
      cheer: () => app.audio.play('cheer')
    };
    function onCue(name) { if (CUES[name]) CUES[name](); }

    function start(botId) {
      const b = app.botById(botId);
      if (!b) return;
      sel.bot = botId;
      D.store.set('play.bot', botId);
      app.audio.unlock();
      app.audio.play('click');
      app.audio.ambient(true);
      closeGame();
      const g = game = {
        id: ++gameSeq, bot: b, session: null, shootout: 0, phase: 'loading', series: { h: 0, b: 0 },
        kicks: [], dives: [], dots: [[], []], goals: [0, 0], pending: null, pendingRec: null, revealed: true,
        names: [t('you'), b.name], firstKicker: sel.first, faults: 0
      };
      setupEl.hidden = true;
      gameEl.hidden = false;
      resultEl.hidden = true;
      noticeEl.hidden = true;
      ensureScene();
      scene.resize();
      scene.setMode('idle');
      renderSpeed();
      renderScoreboard();
      say(t('play.loading', { name: b.name }), '');
      setPad(false);
      app.scrollTo(host);
      g.session = PA.sandbox.openSession(b.entry);
      g.session.send({
        kind: 'session-init', rules: app.jobRules(app.rulesetId), bot: 0, humanSide: 0, humanName: g.names[0],
        seed: 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36), firstKicker: g.firstKicker
      }, 5000).then((out) => {
        if (game !== g) return;
        if (!out.ok) return fail(out.error);
        g.names[1] = out.info.name;
        beginShootout(out);
      });
    }

    function closeGame() {
      if (game && game.session) game.session.close();
      game = null;
    }

    function quit() {
      if (scene) { scene.skip(); scene.setMode('idle'); }
      closeGame();
      app.audio.ambient(false);
      gameEl.hidden = true;
      setupEl.hidden = false;
      renderSetup();
      app.scrollTo(host);
    }

    function fail(err) {
      const g = game;
      if (!g) return;
      g.phase = 'error';
      setPad(false);
      scene.setMode('idle');
      say(t('play.error', { message: err && err.message ? err.message : '?' }), '');
      noticeEl.hidden = true;
      D.clear(resultEl).append(
        el('p', { class: 'error-box', text: t('play.error.detail', { name: g.bot.name }) }),
        el('div', { class: 'result-actions' }, el('button', { type: 'button', class: 'btn primary', on: { click: quit } }, t('play.change'))));
      resultEl.hidden = false;
    }

    function beginShootout(out) {
      const g = game;
      g.shootout = out.index;
      g.pending = out.pending;
      g.dots = [[], []];
      g.goals = [0, 0];
      g.revealed = true;
      resultEl.hidden = true;
      noticeEl.hidden = true;
      renderScoreboard();
      scene.setKeeperSide(1 - out.pending.kicker);
      scene.showBanner(t('play.shootout', { n: out.index }), 'info');
      app.audio.play('whistle');
      commentEl.textContent = '';
      setTimeout(() => { if (game === g) ask(); }, 900);
    }

    function ask() {
      const g = game;
      if (!g) return;
      g.phase = 'await';
      const p = g.pending;
      scene.setKeeperSide(1 - p.kicker);
      renderScoreboard();
      if (p.needKick) {
        scene.setMode('pick-kick');
        say(t('prompt.kick'), null);
      } else {
        scene.setMode('pick-dive');
        say(t('prompt.dive'), null);
      }
      setPad(true, p.needKick ? 'kick' : 'dive');
    }

    function setPad(on, kind) {
      padBtns.forEach((b) => {
        b.disabled = !on;
        b.classList.toggle('kick', kind === 'kick');
        b.classList.toggle('dive', kind === 'dive');
      });
      pad.classList.toggle('idle', !on);
    }

    function choose(z) {
      const g = game;
      if (!g || g.phase !== 'await') return;
      g.phase = 'busy';
      app.audio.unlock();
      scene.setMode('idle');
      setPad(false);
      const input = g.pending.needKick ? { kick: z } : { dive: z };
      if (g.pending.needKick) g.kicks.push(z); else g.dives.push(z);
      g.session.send({ kind: 'session-step', input: input }, 4000).then((out) => {
        if (game !== g) return;
        if (!out.ok) return fail(out.error);
        g.pending = out.pending;
        g.faults = out.faults || 0;
        if (out.faultNotes && out.faultNotes.length) g.faultNote = out.faultNotes[0];
        animate(out.rec);
      });
    }

    function animate(rec) {
      const g = game;
      g.phase = 'anim';
      g.pendingRec = rec;
      g.revealed = false;
      say('', null);
      const vis = { n: rec.shootout * 100 + rec.n, kick: rec.kick, dive: rec.dive, result: rec.result };
      scene.playKick(vis, { kickerSide: rec.kicker, slow: rec.done, quick: app.prefs.fast }).then(() => {
        if (game !== g) return;
        reveal();
        afterKick(rec);
      });
    }

    // the moment the ball arrives: scoreboard, banner, commentary (once per kick)
    function reveal() {
      const g = game;
      if (!g || g.revealed || !g.pendingRec) return;
      g.revealed = true;
      const rec = g.pendingRec;
      g.dots[rec.kicker].push(rec.result === 'goal' ? 'goal' : (rec.result === 'saved' ? 'saved' : 'miss'));
      g.goals = rec.goals.slice();
      renderScoreboard();
      const v = app.verdict(rec, rec.shootout * 100 + rec.n);
      scene.showBanner(v.text, v.tone);
      commentEl.textContent = app.kickLine(rec, rec.kicker === 0 ? g.names[0] : g.names[1], v);
      if (g.faultNote && g.bot.group === 'mine') {
        noticeEl.hidden = false;
        noticeEl.textContent = t('play.faults', { n: g.faults, message: g.faultNote.message.split('\n')[0] });
      }
    }
    function zoneWord(z) { return t('zone.' + z).toLocaleLowerCase(app.lang()); }

    function afterKick(rec) {
      const g = game;
      if (rec.done) return setTimeout(() => { if (game === g) finishShootout(rec); }, 500);
      setTimeout(() => { if (game === g) ask(); }, app.prefs.fast ? 150 : 450);
    }

    function finishShootout(rec) {
      const g = game;
      g.phase = 'over';
      g.lastRec = rec;
      renderScoreboard();          // the extra sudden-death dot goes away
      const won = rec.winner === 0;
      if (won) g.series.h++; else g.series.b++;
      app.recordResult(g.bot.id, won);
      app.audio.play(won ? 'win' : 'lose');
      scene.showBanner(t(won ? 'play.win' : 'play.lose'), won ? 'win' : 'lose');
      if (won) scene.celebrate();
      scene.setMode('idle');
      say(t(won ? 'play.win.line' : 'play.lose.line', { a: rec.goals[0], b: rec.goals[1] }), null);
      renderResult(rec, won);
    }

    function renderResult(rec, won) {
      const g = game;
      const tail = el('div', { class: 'result-actions' },
        el('button', { type: 'button', class: 'btn primary big', on: { click: again } }, t('play.again')),
        el('button', { type: 'button', class: 'btn big', on: { click: quit } }, t('play.change')));
      D.clear(resultEl).append(
        el('h3', { class: 'verdict ' + (won ? 'win' : 'lose'), text: t(won ? 'play.win' : 'play.lose') }),
        el('p', { class: 'final', text: t('play.final', { a: rec.goals[0], b: rec.goals[1], k: rec.kicks[0] + rec.kicks[1], name: g.names[1], sa: g.series.h, sb: g.series.b }) }),
        tendencies(g),
        tail);
      resultEl.hidden = false;
      app.scrollTo(resultEl);
    }

    function again() {
      const g = game;
      if (!g || g.phase !== 'over') return;
      g.phase = 'loading';
      resultEl.hidden = true;
      g.firstKicker = 1 - g.firstKicker;
      g.session.send({ kind: 'session-next', firstKicker: g.firstKicker }, 4000).then((out) => {
        if (game !== g) return;
        if (!out.ok) return fail(out.error);
        beginShootout(out);
      });
    }

    function skip() {
      if (scene && game && game.phase === 'anim') scene.skip();
    }

    // ------------------------------------------------------------------ scoreboard & text
    function say(prompt, comment) {
      promptEl.textContent = prompt || '';
      if (comment !== null && comment !== undefined) commentEl.textContent = comment;
    }

    function renderScoreboard() {
      const g = game;
      if (!g) return;
      const n = D.dotCount(g.dots[0].length, g.dots[1].length, g.phase === 'over');
      for (let s = 0; s < 2; s++) {
        nameEl[s].textContent = g.names[s];
        scoreEl[s].textContent = String(g.goals[s]);
        D.clear(dotsEl[s]);
        for (let i = 0; i < n; i++) {
          const r = g.dots[s][i];
          dotsEl[s].appendChild(el('span', {
            class: 'kd ' + (r ? (r === 'goal' ? 'goal' : 'no') : 'todo'),
            title: r ? t('dot.' + r) : t('dot.todo'),
            text: r ? (r === 'goal' ? '\u2713' : '\u2715') : '\u25CB'
          }));
        }
        const kicking = g.pending && g.phase !== 'over' && g.phase !== 'loading' && g.pending.kicker === s;
        teamEl[s].classList.toggle('turn', !!kicking);
      }
      dotsEl[0].setAttribute('aria-label', t('dots.aria', { name: g.names[0] }));
      dotsEl[1].setAttribute('aria-label', t('dots.aria', { name: g.names[1] }));
      subtitleEl.textContent = t('play.sub', { n: g.shootout || 1, a: g.series.h, b: g.series.b, name: g.names[1] });
    }

    function tendencies(g) {
      const box = el('div', { class: 'tendencies' }, el('h4', { text: t('tend.title') }));
      const parts = [['tend.kicks', g.kicks], ['tend.dives', g.dives]].filter((p) => p[1].length);
      if (!parts.length) return box;
      const grids = el('div', { class: 'tend-grids' });
      parts.forEach((p) => grids.appendChild(heat(t(p[0]), p[1])));
      box.appendChild(grids);
      return box;
    }
    function heat(title, zones) {
      const h = PA.stats.histogram(zones), n = zones.length;
      const block = app.heatBlock(title, h);
      const fav = h.indexOf(Math.max.apply(null, h));
      if (n >= 4) {
        const unp = Math.round(100 * PA.stats.entropy01(h));
        block.append(
          el('p', { text: t('tend.random', { score: unp }) }),
          el('p', { text: t('tend.repeat', { pct: Math.round(100 * PA.stats.repeatRate(zones)) }) }),
          el('p', { class: 'tip', text: t(unp < 80 ? 'tend.tip.low' : 'tend.tip.high', { zone: zoneWord(fav) }) }));
      } else {
        block.appendChild(el('p', { class: 'hint', text: t('tend.few') }));
      }
      return block;
    }

    // ------------------------------------------------------------------ keyboard
    root.addEventListener('keydown', (ev) => {
      if (app.view !== 'play' || !game || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const key = ev.key.toLowerCase();
      if (game.phase === 'await' && Object.prototype.hasOwnProperty.call(KEYS, key)) {
        ev.preventDefault();
        choose(KEYS[key]);
      } else if (game.phase === 'anim' && (key === ' ' || key === 'enter' || key === 'escape')) {
        ev.preventDefault();
        skip();
      }
    });

    // ------------------------------------------------------------------ wiring
    function relabelPad() {
      padBtns.forEach((b, z) => {
        D.$('.zone-name', b).textContent = t('zone.' + z);
        b.setAttribute('aria-label', t('pad.btn', { zone: t('zone.' + z), key: 'QWEASD'[z] }));
      });
    }
    function refresh() {
      relabelPad();
      renderSpeed();
      if (!setupEl.hidden) renderSetup();
      if (game) {
        renderScoreboard();
        if (game.phase === 'await') say(t(game.pending.needKick ? 'prompt.kick' : 'prompt.dive'), null);
        if (game.phase === 'over' && game.lastRec) renderResult(game.lastRec, game.lastRec.winner === 0);
      }
    }
    app.onLang(refresh);
    app.onBots(() => { if (!setupEl.hidden) renderSetup(); });
    app.onRuleset(() => { if (!setupEl.hidden) renderSetup(); });
    refresh();
    renderSetup();

    return {
      onShow() { if (scene) scene.resize(); if (scene) scene.pause(false); },
      onHide() { if (scene) scene.pause(true); app.audio.ambient(false); },
      // used by the Lab ("Play against it") and by shared links
      select(id) { sel.bot = id; D.store.set('play.bot', id); if (!setupEl.hidden) renderSetup(); },
      startWith(id) { start(id); },
      get scene() { return scene; }
    };
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
