/*!
 * Penalty Arena - sandbox (browser side)
 *
 * Starts the Web Workers that run bot code, and talks to them. Bots never run on the
 * page's own thread: a bot with an endless loop only costs a worker, which we terminate
 * when its time is up. Inside the worker the network, storage and extra threads are
 * removed (see runner.js), and the page's Content-Security-Policy forbids connections.
 *
 *   PA.sandbox.selfTest()                 can this page really start a worker? (decided once)
 *   PA.sandbox.run(entries, job)          one-shot job in a fresh worker -> Promise<result>
 *   PA.sandbox.openSession(entry)         long-lived worker for an interactive game
 *   PA.sandbox.tournament(options)        qualification + round robin + standings
 *
 * Every promise resolves (never rejects) with { ok: true, ... } or { ok: false, error }.
 * entries: [{ form: 'expr' | 'body', code, factory? }]
 *
 * Fallback: if the browser cannot start workers, the bots that ship with the page (they
 * carry a ready-made `factory`) are run in the page itself; they are our own code, so
 * this is as safe as the page. Code typed into the Lab is never run there: it needs a worker.
 */
(function (root) {
  'use strict';
  var PA = root.PA || (root.PA = {});

  var workersOk = null;   // null until selfTest() has answered

  function supported() {
    return typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && !!(root.URL && root.URL.createObjectURL);
  }

  function available() {
    return workersOk === null ? supported() : workersOk;
  }

  // Some browsers have the Worker API but refuse to start one from a blob (strict settings,
  // old versions, odd file:// rules). Try once and remember the answer.
  function selfTest() {
    if (workersOk !== null) return Promise.resolve(workersOk);
    return new Promise(function (resolve) {
      if (!supported()) { workersOk = false; return resolve(false); }
      var url = null, w = null, done = false, timer = null;
      function end(ok) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { if (w) w.terminate(); } catch (e) { /* ignore */ }
        if (url) { try { root.URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }
        workersOk = ok;
        resolve(ok);
      }
      try {
        url = root.URL.createObjectURL(new Blob(['self.postMessage("ready");'], { type: 'text/javascript' }));
        w = new Worker(url);
        w.onmessage = function () { end(true); };
        w.onerror = function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); end(false); };
        timer = setTimeout(function () { end(false); }, 3000);
      } catch (e) { end(false); }
    });
  }

  // ---- in-page fallback (trusted, built-in bots only)
  function trustedFactories(entries) {
    var list = [];
    for (var i = 0; i < entries.length; i++) {
      if (!entries[i] || typeof entries[i].factory !== 'function') return null;
      list.push(entries[i].factory);
    }
    return list;
  }

  function localHost(factories) {
    var host = Object.create(PA);          // sees the core, keeps its own factories and session
    host.__factories = factories;
    PA.installRuntime(host, true);
    return host;
  }

  // run later, so that a long tournament lets the page breathe between two matches
  function later(fn) {
    return new Promise(function (resolve) { setTimeout(function () { resolve(fn()); }, 0); });
  }

  function unsupported() {
    return { ok: false, error: { phase: 'unsupported', message: 'This browser cannot run Web Workers.' } };
  }

  function cleanMessage(m) {
    return String(m || 'Unknown error').replace(/^Uncaught\s+/, '');
  }

  // Stack traces from the worker mention the (temporary) blob address of the script. Turn
  // those into "bot code, line N" so that people see lines of their own file.
  function annotate(out, built) {
    if (!out || typeof out !== 'object') return out;
    function fix(text) {
      return String(text).replace(/blob:[^\s)]*?:(\d+):(\d+)/g, function (m, line) {
        var where = PA.mapScriptLine(+line, built.segments);
        return where ? 'bot code, line ' + where.line : 'internal code';
      });
    }
    function fixNotes(list) {
      (list || []).forEach(function (n) { if (n && typeof n.message === 'string') n.message = fix(n.message); });
    }
    function fixError(err) {
      if (!err || typeof err !== 'object') return;
      if (typeof err.stack === 'string') {
        err.stack = fix(err.stack);
        if (!err.line) { var m = /bot code, line (\d+)/.exec(err.stack); if (m) err.line = +m[1]; }
      }
    }
    fixError(out.error);
    if (out.probe) { fixNotes(out.probe.faultNotes); fixError(out.probe.error); }
    if (out.result && out.result.faultNotes) out.result.faultNotes.forEach(fixNotes);
    fixNotes(out.faultNotes);
    return out;
  }

  // Create a worker running the given bots. Returns { worker, built, dispose }.
  function spawn(entries) {
    var built = PA.buildRunnerScript(entries);
    var script = built.script + '\nself.onmessage = function (e) { self.postMessage(PA.run(e.data)); };';
    var url = root.URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
    var worker;
    try { worker = new Worker(url); } catch (e) {
      root.URL.revokeObjectURL(url);
      throw e;
    }
    return {
      worker: worker,
      built: built,
      dispose: function () {
        try { worker.terminate(); } catch (e) { /* ignore */ }
        root.URL.revokeObjectURL(url);
      }
    };
  }

  function loadError(ev, built) {
    var where = PA.mapScriptLine(ev.lineno || 0, built.segments);
    return {
      ok: false,
      error: { phase: 'load', message: cleanMessage(ev.message), line: where ? where.line : null, botIndex: where ? where.index : null }
    };
  }

  function run(entries, job, opts) {
    opts = opts || {};
    var timeoutMs = opts.timeoutMs || 15000;
    if (!available()) {
      var local = trustedFactories(entries);
      if (!local) return Promise.resolve(unsupported());
      return later(function () { return localHost(local).run(job); });
    }
    return new Promise(function (resolve) {
      var sp;
      try { sp = spawn(entries); } catch (e) {
        return resolve({ ok: false, error: { phase: 'unsupported', message: cleanMessage(e && e.message) } });
      }
      var finished = false;
      var timer = setTimeout(function () {
        finish({ ok: false, error: { phase: 'timeout', message: 'The bot took too long (probably an endless loop).' } });
      }, timeoutMs);
      function finish(result) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        sp.dispose();
        resolve(result);
      }
      if (opts.onCancel) opts.onCancel(function () { finish({ ok: false, error: { phase: 'cancelled', message: 'Cancelled' } }); });
      sp.worker.onmessage = function (ev) { finish(annotate(ev.data, sp.built)); };
      sp.worker.onerror = function (ev) {
        if (ev.preventDefault) ev.preventDefault();
        finish(loadError(ev, sp.built));
      };
      sp.worker.onmessageerror = function () { finish({ ok: false, error: { phase: 'run', message: 'The bot returned something that cannot be sent back.' } }); };
      sp.worker.postMessage(job);
    });
  }

  // A worker that stays alive between messages (one human game against one bot).
  function openSession(entry) {
    var sp = null, dead = null, queue = Promise.resolve(), host = null;
    function init() {
      if (!available()) {
        var local = trustedFactories([entry]);
        if (!local) return unsupported();
        host = localHost(local);
        return null;
      }
      try { sp = spawn([entry]); } catch (e) { return { ok: false, error: { phase: 'unsupported', message: cleanMessage(e && e.message) } }; }
      return null;
    }
    var failed = init();
    function send(job, timeoutMs) {
      queue = queue.then(function () {
        if (failed) return failed;
        if (dead) return dead;
        if (host) return later(function () { return host.run(job); });
        return new Promise(function (resolve) {
          var done = false;
          var timer = setTimeout(function () {
            dead = { ok: false, error: { phase: 'timeout', message: 'The bot took too long (probably an endless loop).' } };
            close();
            finish(dead);
          }, timeoutMs || 4000);
          function finish(r) { if (done) return; done = true; clearTimeout(timer); resolve(r); }
          var built = sp.built;
          sp.worker.onmessage = function (ev) { finish(annotate(ev.data, built)); };
          sp.worker.onerror = function (ev) {
            if (ev.preventDefault) ev.preventDefault();
            dead = loadError(ev, built);
            close();
            finish(dead);
          };
          sp.worker.postMessage(job);
        });
      });
      return queue;
    }
    function close() {
      host = null;
      if (sp) { sp.dispose(); sp = null; }
      if (!dead) dead = { ok: false, error: { phase: 'closed', message: 'Session closed' } };
    }
    return { send: send, close: close };
  }

  // ---- tournaments
  // opts: { bots: [{ id, name, entry }], rulesDef, shootouts, seed, onProgress(done, total, label),
  //         concurrency, isCancelled() }
  // Resolves { ok, aggregate, disqualified: [{ id, name, reason }], seconds }
  function tournament(opts) {
    var started = Date.now();
    var jobRules = { id: opts.rulesDef.id, miss: opts.rulesDef.miss, save: opts.rulesDef.save };
    var rules = PA.makeRules(jobRules);
    var value = PA.equilibrium(rules).value;
    var concurrency = Math.max(1, Math.min(4, opts.concurrency || ((root.navigator && root.navigator.hardwareConcurrency) || 2) - 1));
    var disqualified = [];

    // run tasks (functions returning promises) with limited parallelism
    function pool(tasks) {
      return new Promise(function (resolve) {
        var next = 0, active = 0, results = new Array(tasks.length);
        function pump() {
          if (opts.isCancelled && opts.isCancelled()) { tasks.length = next; }
          if (next >= tasks.length && active === 0) return resolve(results);
          while (active < concurrency && next < tasks.length) {
            (function (i) {
              active++; next++;
              tasks[i]().then(function (r) { results[i] = r; active--; pump(); });
            })(next);
          }
        }
        pump();
      });
    }

    var total = opts.bots.length + PA.tournament.pairs(opts.bots.length).length;
    var done = 0;
    function tick(label) { done++; if (opts.onProgress) opts.onProgress(done, total, label); }

    // 1) qualification: can every bot be built and does it answer in time?
    var qualTasks = opts.bots.map(function (b) {
      return function () {
        return run([b.entry], { kind: 'probe', rules: jobRules, bot: 0, seed: 'qualify' }, { timeoutMs: 4000 }).then(function (out) {
          tick(b.name);
          if (!out.ok) return { bot: b, reason: out.error.message };
          if (!out.probe.ok) return { bot: b, reason: out.probe.error.message };
          return { bot: b, info: out.probe.info };
        });
      };
    });

    return pool(qualTasks).then(function (quals) {
      var ok = [];
      quals.forEach(function (q) {
        if (!q) return;
        if (q.reason) disqualified.push({ id: q.bot.id, name: q.bot.name, reason: q.reason });
        else ok.push(q.bot);
      });
      var pairs = PA.tournament.pairs(ok.length);
      total = opts.bots.length + pairs.length;
      var matches = [];
      var tasks = pairs.map(function (pr) {
        return function () {
          var a = ok[pr[0]], b = ok[pr[1]];
          var job = { kind: 'match', rules: jobRules, a: 0, b: 1, seed: opts.seed + ':' + a.id + ':' + b.id, shootouts: opts.shootouts };
          return run([a.entry, b.entry], job, { timeoutMs: 15000 + opts.shootouts * 40 }).then(function (out) {
            tick(a.name + ' - ' + b.name);
            if (out.ok) matches.push({ i: pr[0], j: pr[1], result: out.result });
            else matches.push({ i: pr[0], j: pr[1], error: out.error, failed: true });
            return out;
          });
        };
      });
      return pool(tasks).then(function () {
        var good = matches.filter(function (m) { return !m.failed; });
        var broken = matches.filter(function (m) { return m.failed; });
        if (!broken.length) return finish(ok, good, []);
        // some match crashed or timed out: find out who is to blame by letting every
        // bot involved play a short match against Coin Flip on its own
        var involved = {};
        broken.forEach(function (m) { involved[m.i] = true; involved[m.j] = true; });
        var coin = { form: 'expr', code: PA.getBot('coin-flip').source };
        var suspects = Object.keys(involved).map(Number);
        return pool(suspects.map(function (idx) {
          return function () {
            return run([ok[idx].entry, coin], { kind: 'match', rules: jobRules, a: 0, b: 1, seed: 'solo', shootouts: 20 }, { timeoutMs: 6000 })
              .then(function (out) { return { idx: idx, out: out }; });
          };
        })).then(function (checks) {
          checks.forEach(function (c) {
            if (c && !c.out.ok) disqualified.push({ id: ok[c.idx].id, name: ok[c.idx].name, reason: c.out.error.message });
          });
          return finish(ok, good, broken);
        });
      });
    });

    function finish(botsOk, goodMatches, brokenMatches) {
      var dq = {};
      disqualified.forEach(function (d) { dq[d.id] = true; });
      var keep = botsOk.filter(function (b) { return !dq[b.id]; });
      var index = {};
      keep.forEach(function (b, n) { index[b.id] = n; });
      var remapped = [];
      goodMatches.forEach(function (m) {
        var a = botsOk[m.i], b = botsOk[m.j];
        if (index[a.id] !== undefined && index[b.id] !== undefined) remapped.push({ i: index[a.id], j: index[b.id], result: m.result });
      });
      var failedMatches = [];
      brokenMatches.forEach(function (m) {
        var a = botsOk[m.i], b = botsOk[m.j];
        if (index[a.id] !== undefined && index[b.id] !== undefined) failedMatches.push({ a: a.name, b: b.name, reason: m.error.message });
      });
      var agg = PA.tournament.aggregate(keep.map(function (b) { return { id: b.id, name: b.name }; }), remapped, value);
      return {
        ok: true, aggregate: agg, bots: keep, matches: remapped, disqualified: disqualified,
        failedMatches: failedMatches, value: value, seconds: (Date.now() - started) / 1000
      };
    }
  }

  PA.sandbox = { available: available, selfTest: selfTest, run: run, openSession: openSession, tournament: tournament, annotate: annotate };
})(typeof globalThis !== 'undefined' ? globalThis : this);
