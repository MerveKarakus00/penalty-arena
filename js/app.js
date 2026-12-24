/*!
 * Penalty Arena - application shell
 *
 * Loads the bot files, builds the four tabs, handles language, sound, saved bots,
 * trophies and the address bar (#play #arena #lab #about #bot=<shared bot>).
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  const PA = root.PA, D = PA.dom, el = D.el, I = PA.i18n;
  const doc = root.document;
  const VIEWS = ['play', 'arena', 'lab', 'about'];
  const listeners = { lang: [], bots: [], ruleset: [] };
  const emit = (name, arg) => listeners[name].slice().forEach((fn) => { try { fn(arg); } catch (e) { if (root.console) root.console.error(e); } });

  const app = PA.app = {
    t: (key, params) => I.t(key, params),
    pick: (obj) => I.pick(obj),
    lang: () => I.lang,
    onLang: (fn) => { listeners.lang.push(fn); },
    onBots: (fn) => { listeners.bots.push(fn); },
    onRuleset: (fn) => { listeners.ruleset.push(fn); },
    audio: PA.createAudio(),
    prefs: { fast: !!D.store.get('fast', false) },
    reducedMotion: !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches),
    view: 'play',
    rulesetId: PA.rulesets.def(D.store.get('ruleset', 'classic')).id,
    trophies: D.store.get('trophies', {}) || {},
    customBots: D.store.get('custom', []) || [],
    ui: {},
    loadErrors: []
  };

  // ---------------------------------------------------------------------- bots
  function describeBuiltin(b) {
    return {
      id: b.id, name: b.name, author: b.author, emoji: b.emoji, level: b.level, group: b.group === 'community' ? 'community' : 'classic',
      // only the bots of the project's own `bots/` folder may fall back to running in the page
      // (when the browser has no workers); community bots and the Lab's bots never do.
      blurb: b.blurb, entry: { form: 'expr', code: b.source, factory: b.group === 'community' ? undefined : b.factory },
      factory: b.factory, builtin: true
    };
  }
  function describeCustom(c) {
    return {
      id: c.id, name: c.name, author: c.author || '', emoji: '\uD83E\uDDEA', level: 0, group: 'mine',
      blurb: { en: c.description || '', tr: c.description || '' }, description: c.description || '',
      entry: { form: 'body', code: c.code }, factory: null, builtin: false
    };
  }
  app.bots = () => PA.bots.map(describeBuiltin).concat(app.customBots.map(describeCustom));
  app.botById = (id) => app.bots().filter((b) => b.id === id)[0] || null;

  function slug(s) { return String(s || 'bot').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'bot'; }
  app.addCustomBot = (meta) => {
    const id = 'mine-' + slug(meta.name);
    const rec = { id: id, name: String(meta.name).slice(0, 28), author: String(meta.author || '').slice(0, 40), description: String(meta.description || '').slice(0, 200), code: String(meta.code), savedAt: Date.now() };
    const i = app.customBots.findIndex((c) => c.id === id);
    if (i >= 0) app.customBots[i] = rec; else app.customBots.push(rec);
    if (!D.store.set('custom', app.customBots)) app.toast(app.t('app.nosave'));
    emit('bots', { added: id });
    return describeCustom(rec);
  };
  app.removeCustomBot = (id) => {
    app.customBots = app.customBots.filter((c) => c.id !== id);
    D.store.set('custom', app.customBots);
    emit('bots', { removed: id });
  };
  app.recordResult = (botId, won) => {
    const r = app.trophies[botId] || { w: 0, l: 0 };
    if (won) r.w++; else r.l++;
    app.trophies[botId] = r;
    D.store.set('trophies', app.trophies);
    if (won && r.w === 1) app.toast(app.t('trophy.new', { name: (app.botById(botId) || {}).name || '' }));
  };

  // ---------------------------------------------------------------------- rules
  app.jobRules = (id) => { const d = PA.rulesets.def(id); return { id: d.id, miss: d.miss, save: d.save }; };
  app.setRuleset = (id) => {
    if (id === app.rulesetId) return;
    app.rulesetId = PA.rulesets.def(id).id;
    D.store.set('ruleset', app.rulesetId);
    emit('ruleset', app.rulesetId);
  };

  // ---------------------------------------------------------------------- text helpers
  const zoneWord = (z) => app.t('zone.' + z).toLocaleLowerCase(I.lang);
  app.verdict = (rec, n) => {
    const flavor = PA.geometry.flavorFor({ n: n, kick: rec.kick, dive: rec.dive, result: rec.result });
    const key = rec.result === 'goal' ? 'goal' : (rec.result === 'saved' ? 'saved' : flavor);
    return { key: key, text: app.t('banner.' + key), tone: rec.result === 'goal' ? 'goal' : (rec.result === 'saved' ? 'saved' : 'miss') };
  };
  app.kickLine = (rec, who, v) => app.t('res.line', { who: who, verdict: v.text, kick: zoneWord(rec.kick), dive: zoneWord(rec.dive) });

  // a 3 x 2 heat grid: how often each zone was used
  app.heatBlock = (title, hist) => {
    const n = hist.reduce((a, b) => a + b, 0) || 1, max = Math.max.apply(null, hist) || 1;
    const grid = el('div', { class: 'heat', role: 'img', 'aria-label': title + ': ' + hist.map((c, z) => app.t('zone.' + z) + ' ' + Math.round(100 * c / n) + '%').join(', ') });
    for (let z = 0; z < 6; z++) {
      grid.appendChild(el('div', { class: 'cell', style: { '--p': (hist[z] / max).toFixed(3) } },
        el('b', { text: Math.round(100 * hist[z] / n) + '%' }), el('small', { text: app.t('zone.' + z) })));
    }
    return el('div', { class: 'tend' }, el('h5', { text: title }), grid);
  };

  // ---------------------------------------------------------------------- small UI services
  app.scrollTo = (node) => {
    try { node.scrollIntoView({ behavior: app.reducedMotion ? 'auto' : 'smooth', block: 'start' }); } catch (e) { /* ignore */ }
  };
  let toastTimer = 0;
  const toastEl = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite', hidden: true });
  app.toast = (text, action) => {
    D.clear(toastEl).append(el('span', { text: text }));
    if (action) toastEl.appendChild(el('button', { type: 'button', class: 'btn tiny', on: { click: () => { toastEl.hidden = true; action.fn(); } } }, action.label));
    toastEl.hidden = false;
    root.clearTimeout(toastTimer);
    toastTimer = root.setTimeout(() => { toastEl.hidden = true; }, action ? 8000 : 4200);
  };

  // ---------------------------------------------------------------------- views and routing
  function show(view) {
    if (VIEWS.indexOf(view) < 0) view = 'play';
    const prev = app.view;
    if (prev !== view && app.ui[prev] && app.ui[prev].onHide) app.ui[prev].onHide();
    app.view = view;
    VIEWS.forEach((v) => {
      const sec = D.$('#view-' + v), tab = D.$('#tab-' + v);
      sec.hidden = v !== view;
      tab.setAttribute('aria-selected', v === view ? 'true' : 'false');
      tab.tabIndex = v === view ? 0 : -1;
    });
    if (app.ui[view] && app.ui[view].onShow) app.ui[view].onShow();
  }
  app.go = (view) => {
    if (root.location.hash !== '#' + view) root.location.hash = view;
    else show(view);
  };
  function route() {
    const h = String(root.location.hash || '').replace(/^#/, '');
    if (h.indexOf('bot=') === 0) {
      app.ui.lab.loadShared(h.slice(4)).then((ok) => {
        try { root.history.replaceState(null, '', '#lab'); } catch (e) { /* ignore */ }
        show(ok ? 'lab' : app.view);
      });
      return;
    }
    show(VIEWS.indexOf(h) >= 0 ? h : 'play');
  }

  function buildHeader() {
    // the sticky header must never hide what we scroll to: measure it
    const bar = D.$('.topbar');
    const measure = () => doc.documentElement.style.setProperty('--header-h', bar.offsetHeight + 'px');
    measure();
    root.addEventListener('resize', measure);
    if (root.ResizeObserver) new root.ResizeObserver(measure).observe(bar);
    const tabs = D.$('.tabs');
    tabs.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-view]');
      if (b) app.go(b.getAttribute('data-view'));
    });
    tabs.addEventListener('keydown', (ev) => {
      const keys = { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' };
      if (!(ev.key in keys)) return;
      const i = VIEWS.indexOf(app.view);
      const n = keys[ev.key] === 'first' ? 0 : (keys[ev.key] === 'last' ? VIEWS.length - 1 : (i + keys[ev.key] + VIEWS.length) % VIEWS.length);
      ev.preventDefault();
      app.go(VIEWS[n]);
      D.$('#tab-' + VIEWS[n]).focus();
    });

    // language switch: one button per language
    const langBox = D.$('#langs');
    function renderLangs() {
      D.clear(langBox);
      I.languages().forEach((code) => langBox.appendChild(el('button', {
        type: 'button', class: 'lang-btn', lang: code, 'aria-pressed': code === I.lang ? 'true' : 'false',
        title: PA.langName[code] || code, on: { click: () => I.set(code) }
      }, code.toUpperCase())));
    }
    renderLangs();
    app.onLang(renderLangs);

    // sound
    const mute = D.$('#btn-mute');
    function renderMute() {
      const m = app.audio.isMuted();
      mute.setAttribute('aria-pressed', m ? 'true' : 'false');
      mute.setAttribute('aria-label', app.t(m ? 'sound.off' : 'sound.on'));
      mute.title = app.t(m ? 'sound.off' : 'sound.on');
      mute.classList.toggle('muted', m);
    }
    mute.addEventListener('click', () => { app.audio.unlock(); app.audio.toggle(); renderMute(); app.audio.play('click'); });
    renderMute();
    app.onLang(renderMute);
    if (!app.audio.supported) mute.hidden = true;
  }

  // ---------------------------------------------------------------------- start
  function loadScript(src) {
    return new Promise((resolve) => {
      const s = doc.createElement('script');
      s.src = src;
      s.onload = () => resolve(true);
      s.onerror = () => { app.loadErrors.push(src); resolve(false); };
      doc.head.appendChild(s);
    });
  }
  // the bot files are listed in bots/manifest.js and community/manifest.js. They are
  // loaded one after the other so that the order of the menus never changes.
  function loadBots() {
    return (PA.botFiles || []).reduce((p, file) => p.then(() => loadScript(file)), Promise.resolve());
  }

  function boot() {
    I.init();
    doc.body.appendChild(toastEl);
    buildHeader();
    // not fatal: without workers the project's own bots still run in the page (see sandbox.js)
    app.noWorkers = !PA.sandbox.available();
    app.ui.play = PA.ui.play(app);
    app.ui.arena = PA.ui.arena(app);
    app.ui.lab = PA.ui.lab(app);
    app.ui.about = PA.ui.about(app);
    I.apply();
    I.onChange(() => { I.apply(); emit('lang'); });
    // first user gesture unlocks sound
    const unlock = () => { app.audio.unlock(); };
    root.addEventListener('pointerdown', unlock, { once: true });
    root.addEventListener('keydown', unlock, { once: true });
    root.addEventListener('hashchange', route);
    // pause the stage and the crowd when the tab is in the background
    doc.addEventListener('visibilitychange', () => {
      const ui = app.ui[app.view];
      if (doc.hidden) { if (ui && ui.onHide) ui.onHide(); } else if (ui && ui.onShow) ui.onShow();
    });
    route();
    if (app.noWorkers) app.toast(app.t('app.noworkers'));
    else if (app.loadErrors.length) app.toast(app.t('app.loaderr', { files: app.loadErrors.join(', ') }));
    doc.documentElement.classList.add('ready');
  }

  loadBots().then(() => PA.sandbox.selfTest()).then(boot);
})(typeof globalThis !== 'undefined' ? globalThis : this);
