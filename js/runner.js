/*!
 * Penalty Arena - runner
 *
 * Bots are plain text that has to run somewhere safe. This file builds the script that
 * runs inside the sandbox (a Web Worker in the browser, a vm context in Node):
 *
 *     scrub dangerous globals -> core.js -> job runtime -> your bots
 *
 * and contains the job runtime itself: PA.run(job) understands
 *   probe         build a bot and let it play a few kicks (finds syntax / contract errors)
 *   match         play N shootouts between two bots and return the numbers
 *   session-init  start an interactive shootout: a human against one bot
 *   session-step  the human has chosen, resolve one kick
 *   session-next  start the next shootout against the same bot (it remembers you)
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';

  // ---- runs INSIDE the sandbox. Keep it self-contained (it is embedded as text).
  function runtime(PA, local) {
    var logs = [];
    var session = null;

    function describe(e) {
      return { message: e && e.message ? String(e.message) : String(e), stack: e && e.stack ? String(e.stack) : '' };
    }

    // Bot code may call console.log: collect a limited amount for the Lab to show.
    var capture = function (kind) {
      return function () {
        if (logs.length >= 60) return;
        var parts = [];
        for (var i = 0; i < arguments.length; i++) {
          var a = arguments[i], s;
          try { s = typeof a === 'string' ? a : JSON.stringify(a); } catch (e) { s = String(a); }
          parts.push(String(s));
        }
        logs.push((kind === 'log' ? '' : kind + ': ') + parts.join(' ').slice(0, 300));
      };
    };
    var fakeConsole = { log: capture('log'), info: capture('log'), warn: capture('warn'), error: capture('error'), debug: capture('log') };
    // inside a worker the console is replaced (to collect what a bot prints); in the page itself it is left alone
    if (!local) {
      try { Object.defineProperty(typeof self !== 'undefined' ? self : globalThis, 'console', { value: fakeConsole, configurable: true, writable: true }); } catch (e) { /* ignore */ }
    }

    function build(index, rules) {
      var factory = PA.__factories[index];
      try { return PA.makeBot(factory, rules); } catch (e) {
        var d = describe(e);
        d.phase = 'create';
        d.botIndex = index;
        throw d;
      }
    }

    PA.run = function (job) {
      logs = [];
      try {
        var out, rules;
        if (job.kind === 'probe') {
          rules = PA.makeRules(job.rules);
          out = { ok: true, probe: PA.probe(PA.__factories[job.bot], rules, job.seed) };
        } else if (job.kind === 'match') {
          rules = PA.makeRules(job.rules);
          var a = build(job.a, rules), b = build(job.b, rules);
          var ia = PA.botInfo(a), ib = PA.botInfo(b);
          var res = PA.engine.playMatch({
            a: { name: ia.name, bot: a }, b: { name: ib.name, bot: b },
            rules: rules, seed: job.seed, shootouts: job.shootouts, log: !!job.log
          });
          out = { ok: true, result: res, info: [ia, ib] };
        } else if (job.kind === 'session-init') {
          rules = PA.makeRules(job.rules);
          var bot = build(job.bot, rules);
          var info = PA.botInfo(bot);
          var humanSide = job.humanSide === 1 ? 1 : 0;
          var seed = String(job.seed);
          var players = [];
          players[humanSide] = PA.engine.createPlayer({ human: true, name: job.humanName || 'You' }, humanSide, seed, rules);
          players[1 - humanSide] = PA.engine.createPlayer({ bot: bot, name: info.name }, 1 - humanSide, seed, rules);
          session = {
            rules: rules, players: players, seed: seed, humanSide: humanSide,
            rngOutcome: PA.makeRng(seed + '|outcome'), faultRng: PA.makeRng(seed + '|fault'),
            index: 0, shootout: null, wins: [0, 0]
          };
          out = startShootout(job.firstKicker);
          out.info = info;
        } else if (job.kind === 'session-next') {
          if (!session) throw new Error('No session');
          out = startShootout(job.firstKicker);
        } else if (job.kind === 'session-step') {
          if (!session || !session.shootout) throw new Error('No shootout in progress');
          var rec = session.shootout.step(job.input);
          if (rec.done) session.wins[rec.winner]++;
          var bp = session.players[1 - session.humanSide];
          out = {
            ok: true, rec: rec, wins: session.wins.slice(),
            pending: rec.done ? null : session.shootout.pending(),
            faults: bp.faults, faultNotes: bp.faultNotes
          };
        } else {
          throw new Error('Unknown job: ' + job.kind);
        }
        out.logs = logs;
        return out;
      } catch (e) {
        var d = e && typeof e === 'object' && e.phase ? e : describe(e);
        d.logs = logs;
        return { ok: false, error: d, logs: logs };
      }
    };

    function startShootout(firstKicker) {
      session.index++;
      session.shootout = PA.engine.createShootout({
        players: session.players, rules: session.rules, rngOutcome: session.rngOutcome, faultRng: session.faultRng,
        index: session.index, total: session.index, firstKicker: firstKicker === 1 ? 1 : 0,
        opts: { callMs: PA.limits.callMs, seededMathRandom: true }
      });
      return { ok: true, index: session.index, pending: session.shootout.pending(), wins: session.wins.slice() };
    }
  }

  // Globals a bot must not have: no network, no storage, no extra threads.
  // Some of them (fetch, importScripts, indexedDB, caches) do not live on the global object
  // itself but on a prototype above it, so hiding the global one is not enough: a bot could
  // read them from Object.getPrototypeOf(self). They are removed all the way up the chain.
  // (This is the first layer. The page's Content-Security-Policy is the second: even a
  // function that slipped through cannot open a connection.)
  function scrub() {
    var g = typeof self !== 'undefined' ? self : globalThis;
    function kill(obj, k) {
      try { Object.defineProperty(obj, k, { value: undefined, writable: false, configurable: false }); } catch (e) {
        try { obj[k] = undefined; } catch (e2) { /* ignore */ }
      }
    }
    function killDeep(obj, k) {
      kill(obj, k);
      var o = Object.getPrototypeOf(obj);
      while (o && o !== Object.prototype) {
        if (Object.prototype.hasOwnProperty.call(o, k)) kill(o, k);
        o = Object.getPrototypeOf(o);
      }
    }
    ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'importScripts', 'indexedDB', 'caches',
      'BroadcastChannel', 'SharedWorker', 'Worker', 'RTCPeerConnection', 'WebTransport', 'Request', 'Response',
      'webkitRequestFileSystem', 'webkitRequestFileSystemSync', 'webkitResolveLocalFileSystemURL', 'webkitResolveLocalFileSystemSyncURL'
    ].forEach(function (k) { killDeep(g, k); });
    // persistent storage and cross-tab locks hang off navigator (the origin-private file system, for one)
    if (g.navigator) ['storage', 'storageBuckets', 'locks', 'serviceWorker'].forEach(function (k) { killDeep(g.navigator, k); });
  }

  var PA = root.PA || (root.PA = {});
  PA.sources = PA.sources || {};
  PA.sources.runtime = '(' + runtime.toString() + ')(PA);';
  PA.installRuntime = runtime;   // used for the in-page fallback of sandbox.js
  PA.sources.scrub = '(' + scrub.toString() + ')();';

  // entries: [{ form: 'expr' | 'body', code }]. Returns { script, segments } where each
  // segment tells on which line of the script a bot's code starts (to map error lines).
  PA.buildRunnerScript = function (entries) {
    var lines = [], segments = [];
    function add(text) { Array.prototype.push.apply(lines, text.split('\n')); }
    add('"use strict";');
    add('var PA = {};');
    add(PA.sources.scrub);
    add(PA.sources.core);
    add(PA.sources.runtime);
    add('PA.__factories = [];');
    add('Object.keys(PA).forEach(function (k) { if (k !== "__factories" && PA[k] && typeof PA[k] === "object") Object.freeze(PA[k]); });');
    add('Object.freeze(PA);');
    entries.forEach(function (entry, i) {
      var codeLines = String(entry.code).split('\n');
      if (entry.form === 'body') {
        add('PA.__factories.push((function () { "use strict";');
        segments.push({ index: i, start: lines.length + 1, count: codeLines.length });
        Array.prototype.push.apply(lines, codeLines);
        add(';return typeof create === "function" ? create : undefined; })());');
      } else {
        add('PA.__factories.push((function () { return (');
        segments.push({ index: i, start: lines.length + 1, count: codeLines.length });
        Array.prototype.push.apply(lines, codeLines);
        add('\n); })());');
      }
    });
    return { script: lines.join('\n'), segments: segments };
  };

  // Which bot and which line of its own code does a line of the script belong to?
  PA.mapScriptLine = function (line, segments) {
    for (var i = 0; i < segments.length; i++) {
      var s = segments[i];
      if (line >= s.start && line < s.start + s.count) return { index: s.index, line: line - s.start + 1 };
    }
    return null;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
