/*!
 * Penalty Arena - core
 *
 * Everything that decides who wins lives in this single file: the rules, a seeded
 * random generator, an exact solver for zero-sum games, the shootout engine and the
 * tournament maths. There is no DOM in here, so the same file runs
 *   - in the page (script tag),
 *   - inside the Web Worker that sandboxes bots (its source text is embedded there),
 *   - in Node (tests and the command-line arena).
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';

  // The whole module is one function so that its source text (core.toString()) can be
  // embedded into a worker script. Do not reference anything outside of it.
  function core(PA) {
    var VERSION = '1.0.0';

    // ---------------------------------------------------------------- constants
    // Zones are numbered row by row, top row first:
    //   0 TL  1 TC  2 TR
    //   3 BL  4 BC  5 BR
    var ZONES = ['TL', 'TC', 'TR', 'BL', 'BC', 'BR'];
    var ZONE_COL = [0, 1, 2, 0, 1, 2]; // 0 left, 1 centre, 2 right
    var ZONE_ROW = [0, 0, 0, 1, 1, 1]; // 0 top, 1 bottom
    var REGULATION_KICKS = 5;

    PA.VERSION = VERSION;
    PA.ZONES = ZONES;
    PA.ZONE_COL = ZONE_COL;
    PA.ZONE_ROW = ZONE_ROW;
    PA.REGULATION_KICKS = REGULATION_KICKS;
    // A single call to kick() or dive() should be far faster than this (milliseconds).
    PA.limits = { callMs: 50, avgCallMs: 5 };

    function deepFreeze(o) {
      if (o && typeof o === 'object' && !Object.isFrozen(o)) {
        Object.freeze(o);
        Object.keys(o).forEach(function (k) { deepFreeze(o[k]); });
      }
      return o;
    }

    function toZone(v) {
      if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v < 6 ? v : -1;
      if (typeof v === 'string') return ZONES.indexOf(v.trim().toUpperCase());
      return -1;
    }
    PA.toZone = toZone;

    // ---------------------------------------------------------------- rules
    // A ruleset is data: for every kick zone the chance that the shot goes off target
    // (miss) and, for every pair (kick zone, dive zone), the chance that the keeper
    // stops a shot that is on target (save).
    //   P(goal | kick k, dive d) = (1 - miss[k]) * (1 - save[k][d])
    function makeRules(def) {
      var i, j;
      if (!def || !Array.isArray(def.miss) || def.miss.length !== 6) throw new Error('rules.miss must be an array of 6 numbers');
      if (!Array.isArray(def.save) || def.save.length !== 6) throw new Error('rules.save must be a 6x6 matrix');
      var miss = [], save = [], goal = [];
      for (i = 0; i < 6; i++) {
        var m = Number(def.miss[i]);
        if (!(m >= 0 && m <= 1)) throw new Error('rules.miss[' + i + '] must be between 0 and 1');
        miss.push(m);
        if (!Array.isArray(def.save[i]) || def.save[i].length !== 6) throw new Error('rules.save[' + i + '] must have 6 numbers');
        save.push([]); goal.push([]);
        for (j = 0; j < 6; j++) {
          var s = Number(def.save[i][j]);
          if (!(s >= 0 && s <= 1)) throw new Error('rules.save[' + i + '][' + j + '] must be between 0 and 1');
          save[i].push(s);
          goal[i].push((1 - m) * (1 - s));
        }
      }
      return deepFreeze({ id: String(def.id || 'custom'), zones: ZONES.slice(), miss: miss, save: save, goal: goal });
    }
    PA.makeRules = makeRules;

    // ---------------------------------------------------------------- random numbers
    // Seeded and reproducible: same seed, same match. (xmur3 hash + sfc32, public domain.)
    function xmur3(str) {
      var h = 1779033703 ^ str.length;
      for (var i = 0; i < str.length; i++) {
        h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
        h = (h << 13) | (h >>> 19);
      }
      return function () {
        h = Math.imul(h ^ (h >>> 16), 2246822507);
        h = Math.imul(h ^ (h >>> 13), 3266489909);
        return (h ^= h >>> 16) >>> 0;
      };
    }
    function sfc32(a, b, c, d) {
      return function () {
        a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
        var t = (a + b) | 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) | 0;
        c = (c << 21) | (c >>> 11);
        d = (d + 1) | 0;
        t = (t + d) | 0;
        c = (c + t) | 0;
        return (t >>> 0) / 4294967296;
      };
    }
    function makeRng(seed) {
      var seeder = xmur3(String(seed));
      var f = sfc32(seeder(), seeder(), seeder(), seeder());
      for (var i = 0; i < 12; i++) f();
      return {
        // float in [0, 1)
        next: f,
        // integer in [0, n)
        int: function (n) { return Math.floor(f() * n); },
        // true with probability p
        chance: function (p) { return f() < p; },
        // random element of an array
        pick: function (arr) { return arr[Math.floor(f() * arr.length)]; },
        // index drawn with the given weights (they do not have to sum to 1)
        weighted: function (w) {
          var total = 0, i2;
          for (i2 = 0; i2 < w.length; i2++) total += w[i2] > 0 ? w[i2] : 0;
          if (!(total > 0)) return Math.floor(f() * w.length);
          var r = f() * total;
          for (i2 = 0; i2 < w.length; i2++) {
            r -= w[i2] > 0 ? w[i2] : 0;
            if (r < 0) return i2;
          }
          return w.length - 1;
        }
      };
    }
    PA.makeRng = makeRng;

    // ---------------------------------------------------------------- zero-sum game solver
    // Exact solution of a matrix game by the simplex method (Bland's rule, so it always
    // terminates). The row player maximises, the column player minimises.
    // Returns { value, row: [...], col: [...] } - optimal mixed strategies for both.
    function solveZeroSum(A) {
      var m = A.length, n = A[0].length, i, j;
      var EPS = 1e-12;
      var min = Infinity;
      for (i = 0; i < m; i++) for (j = 0; j < n; j++) if (A[i][j] < min) min = A[i][j];
      var shift = 1 - min; // every entry becomes >= 1, so the value is positive
      var cols = n + m + 1;
      var T = [], r;
      for (i = 0; i < m; i++) {
        r = new Array(cols).fill(0);
        for (j = 0; j < n; j++) r[j] = A[i][j] + shift;
        r[n + i] = 1;
        r[cols - 1] = 1;
        T.push(r);
      }
      r = new Array(cols).fill(0);
      for (j = 0; j < n; j++) r[j] = -1;
      T.push(r);
      var basis = [];
      for (i = 0; i < m; i++) basis.push(n + i);

      for (var iter = 0; iter < 10000; iter++) {
        var e = -1;
        for (j = 0; j < cols - 1; j++) if (T[m][j] < -EPS) { e = j; break; }
        if (e < 0) break;
        var lead = -1, best = Infinity;
        for (i = 0; i < m; i++) {
          if (T[i][e] > EPS) {
            var ratio = T[i][cols - 1] / T[i][e];
            if (ratio < best - EPS || (Math.abs(ratio - best) <= EPS && lead >= 0 && basis[i] < basis[lead])) {
              best = ratio; lead = i;
            }
          }
        }
        if (lead < 0) throw new Error('solveZeroSum: unbounded (should be impossible)');
        var p = T[lead][e];
        for (j = 0; j < cols; j++) T[lead][j] /= p;
        for (i = 0; i <= m; i++) {
          if (i !== lead && T[i][e] !== 0) {
            var f = T[i][e];
            for (j = 0; j < cols; j++) T[i][j] -= f * T[lead][j];
          }
        }
        basis[lead] = e;
      }
      var vShifted = 1 / T[m][cols - 1];
      var col = new Array(n).fill(0), row = new Array(m).fill(0);
      for (i = 0; i < m; i++) if (basis[i] < n) col[basis[i]] = T[i][cols - 1] * vShifted;
      for (i = 0; i < m; i++) row[i] = T[m][n + i] * vShifted;
      function clean(v) {
        var s = 0, k;
        for (k = 0; k < v.length; k++) { if (v[k] < 1e-12) v[k] = 0; s += v[k]; }
        for (k = 0; k < v.length; k++) v[k] /= s;
        return v;
      }
      return { value: vShifted - shift, row: clean(row), col: clean(col) };
    }
    PA.solveZeroSum = solveZeroSum;

    // The equilibrium of a ruleset: how often to aim at / dive to each zone, and the
    // scoring probability both sides can guarantee.
    var equilibriumCache = {};
    PA.equilibrium = function (rules) {
      var key = rules.id + '|' + rules.goal.map(function (r) { return r.join(','); }).join(';');
      if (!equilibriumCache[key]) {
        var s = solveZeroSum(rules.goal);
        equilibriumCache[key] = { value: s.value, kick: s.row, dive: s.col };
      }
      return equilibriumCache[key];
    };

    // ---------------------------------------------------------------- engine
    function now() {
      return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    }

    // Does the shootout have a winner yet? 0 / 1, or -1 if it goes on.
    function shootoutWinner(goals, kicks) {
      var ga = goals[0], gb = goals[1], ka = kicks[0], kb = kicks[1];
      if (ka >= REGULATION_KICKS && kb >= REGULATION_KICKS) {
        return ka === kb && ga !== gb ? (ga > gb ? 0 : 1) : -1;
      }
      var remA = Math.max(0, REGULATION_KICKS - ka);
      var remB = Math.max(0, REGULATION_KICKS - kb);
      if (ga > gb + remB) return 0;
      if (gb > ga + remA) return 1;
      return -1;
    }

    // A player is a bot object ({ kick(ctx), dive(ctx) }) or a human (decisions come
    // from outside through step(input)).
    function createPlayer(def, side, seed, rules) {
      var rng = makeRng(seed + '|bot' + side);
      var h = {
        history: [], myKicks: [], myDives: [], theirKicks: [], theirDives: []
      };
      var p = {
        side: side,
        name: def.name || (def.human ? 'You' : 'Bot'),
        bot: def.bot || null,
        human: !!def.human,
        rng: rng,
        view: h,
        faults: 0, faultNotes: [], slow: 0, calls: 0, callMs: 0,
        mathRandom: function () { return rng.next(); },
        ctx: {
          role: 'kick',
          rng: rng,
          shootout: 1,
          shootouts: 1,
          score: { me: 0, them: 0 },
          taken: { me: 0, them: 0 },
          sudden: false,
          last: null,
          history: h.history,
          myKicks: h.myKicks,
          myDives: h.myDives,
          theirKicks: h.theirKicks,
          theirDives: h.theirDives
        }
      };
      return p;
    }

    function fillCtx(p, opp, role, sh) {
      var c = p.ctx;
      c.role = role;
      c.shootout = sh.index;
      c.shootouts = sh.total;
      c.score.me = sh.goals[p.side];
      c.score.them = sh.goals[opp.side];
      c.taken.me = sh.kicks[p.side];
      c.taken.them = sh.kicks[opp.side];
      c.sudden = sh.kicks[sh.kickerSide] >= REGULATION_KICKS;
      c.last = p.view.history.length ? p.view.history[p.view.history.length - 1] : null;
      return c;
    }

    function noteFault(p, role, sh, message) {
      p.faults++;
      if (p.faultNotes.length < 3) p.faultNotes.push({ role: role, shootout: sh.index, message: message });
    }

    // Ask a bot for a zone. Whatever goes wrong (exception, nonsense, no such method),
    // the match goes on with a random zone and the problem is counted.
    function decide(p, opp, role, sh, faultRng, opts) {
      var fn = p.bot && p.bot[role];
      if (typeof fn !== 'function') return faultRng.int(6); // a bot may define only one role
      var c = fillCtx(p, opp, role, sh);
      var saved = Math.random, err = null, out;
      if (opts.seededMathRandom) Math.random = p.mathRandom;
      var t0 = now();
      try { out = fn.call(p.bot, c); } catch (e) { err = e; }
      var dt = now() - t0;
      if (opts.seededMathRandom) Math.random = saved;
      p.calls++; p.callMs += dt;
      if (dt > opts.callMs) p.slow++;
      if (err) {
        noteFault(p, role, sh, role + '() threw: ' + (err && err.message ? err.message : String(err)) + (err && err.stack ? '\n' + String(err.stack).split('\n').slice(1, 3).join('\n') : ''));
        return faultRng.int(6);
      }
      var z = toZone(out);
      if (z < 0) {
        var shown;
        try { shown = typeof out === 'string' ? JSON.stringify(out) : String(out); } catch (e2) { shown = typeof out; }
        noteFault(p, role, sh, role + '() must return a zone 0-5 (or "TL".."BR"), got ' + String(shown).slice(0, 40));
        return faultRng.int(6);
      }
      return z;
    }

    var RESULT_CODE = { goal: 0, saved: 1, miss: 2 };
    PA.RESULT_CODE = RESULT_CODE;

    // One penalty shootout. Call step() once per kick until done.
    //   cfg: { players: [p0, p1], rules, rngOutcome, faultRng, index, total, firstKicker, opts }
    function createShootout(cfg) {
      var players = cfg.players, rules = cfg.rules;
      var opts = cfg.opts || {};
      var sh = {
        index: cfg.index || 1,
        total: cfg.total || 1,
        goals: [0, 0],
        kicks: [0, 0],
        kickerSide: cfg.firstKicker === 1 ? 1 : 0,
        done: false,
        winner: -1,
        count: 0,
        // who has to decide next, and does a human have to answer?
        pending: function () {
          var k = sh.kickerSide, g = 1 - k;
          return { kicker: k, keeper: g, needKick: players[k].human, needDive: players[g].human };
        },
        step: function (input) {
          if (sh.done) throw new Error('This shootout is over.');
          input = input || {};
          var k = sh.kickerSide, g = 1 - k;
          var pk = players[k], pg = players[g];
          var kz, dz;
          if (pk.human) {
            kz = toZone(input.kick);
            if (kz < 0) throw new Error('A human kicker needs input.kick (0-5).');
          } else kz = decide(pk, pg, 'kick', sh, cfg.faultRng, opts);
          if (pg.human) {
            dz = toZone(input.dive);
            if (dz < 0) throw new Error('A human keeper needs input.dive (0-5).');
          } else dz = decide(pg, pk, 'dive', sh, cfg.faultRng, opts);

          // two draws every time, whatever the outcome, so replays stay in step
          var u = cfg.rngOutcome.next(), v = cfg.rngOutcome.next();
          var result = u < rules.miss[kz] ? 'miss' : (v < rules.save[kz][dz] ? 'saved' : 'goal');

          sh.kicks[k]++;
          if (result === 'goal') sh.goals[k]++;
          sh.count++;
          var entry = { role: 'kick', kick: kz, dive: dz, result: result, shootout: sh.index };
          var entryG = { role: 'dive', kick: kz, dive: dz, result: result, shootout: sh.index };
          pk.view.history.push(entry); pk.view.myKicks.push(kz); pk.view.theirDives.push(dz);
          pg.view.history.push(entryG); pg.view.myDives.push(dz); pg.view.theirKicks.push(kz);

          var winner = shootoutWinner(sh.goals, sh.kicks);
          var rec = {
            n: sh.count, shootout: sh.index, kicker: k, kick: kz, dive: dz, result: result,
            goals: sh.goals.slice(), kicks: sh.kicks.slice(),
            sudden: sh.kicks[k] > REGULATION_KICKS, done: winner >= 0, winner: winner
          };
          if (winner >= 0) { sh.done = true; sh.winner = winner; } else sh.kickerSide = g;
          return rec;
        }
      };
      return sh;
    }

    // Play a whole match: `shootouts` shootouts between two bots. Bots keep their memory
    // (history) across the shootouts, so they can learn their opponent.
    //   cfg: { a: {bot, name}, b: {bot, name}, rules, seed, shootouts, log }
    function playMatch(cfg) {
      var rules = cfg.rules;
      var seed = String(cfg.seed == null ? 'pa' : cfg.seed);
      var total = cfg.shootouts || 101;
      var opts = { callMs: PA.limits.callMs, seededMathRandom: cfg.seededMathRandom !== false };
      var rngOutcome = makeRng(seed + '|outcome');
      var faultRng = makeRng(seed + '|fault');
      var players = [createPlayer(cfg.a, 0, seed, rules), createPlayer(cfg.b, 1, seed, rules)];
      var res = {
        seed: seed, shootouts: total, rules: rules.id,
        names: [players[0].name, players[1].name],
        wins: [0, 0], goals: [0, 0], kicks: [0, 0], saves: [0, 0], misses: [0, 0],
        kickHist: [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]],
        diveHist: [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]],
        faults: [0, 0], faultNotes: [[], []], slowCalls: [0, 0], avgCallMs: [0, 0],
        log: cfg.log ? [] : null
      };
      for (var s = 1; s <= total; s++) {
        var sh = createShootout({
          players: players, rules: rules, rngOutcome: rngOutcome, faultRng: faultRng,
          index: s, total: total, firstKicker: (s - 1) % 2, opts: opts
        });
        while (!sh.done) {
          var rec = sh.step();
          var k = rec.kicker, g = 1 - k;
          res.kicks[k]++;
          res.kickHist[k][rec.kick]++;
          res.diveHist[g][rec.dive]++;
          if (rec.result === 'goal') res.goals[k]++;
          else if (rec.result === 'saved') res.saves[g]++;
          else res.misses[k]++;
          if (res.log) res.log.push(rec);
        }
        res.wins[sh.winner]++;
      }
      for (var i = 0; i < 2; i++) {
        res.faults[i] = players[i].faults;
        res.faultNotes[i] = players[i].faultNotes;
        res.slowCalls[i] = players[i].slow;
        res.avgCallMs[i] = players[i].calls ? players[i].callMs / players[i].calls : 0;
      }
      return res;
    }

    PA.engine = {
      toZone: toZone,
      shootoutWinner: shootoutWinner,
      createPlayer: createPlayer,
      createShootout: createShootout,
      playMatch: playMatch
    };

    // ---------------------------------------------------------------- bots
    // The environment a bot's create(env) receives.
    PA.makeEnv = function (rules) {
      return Object.freeze({
        rules: rules,
        zones: ZONES,
        solve: solveZeroSum,
        equilibrium: function () { return PA.equilibrium(rules); }
      });
    };

    // Turn a factory function into a bot object, checking its shape.
    // Throws an Error with a friendly message if the bot is unusable.
    PA.makeBot = function (factory, rules) {
      if (typeof factory !== 'function') {
        throw new Error('Your code must define a function called create() that returns the bot.');
      }
      var bot = factory(PA.makeEnv(rules));
      if (!bot || typeof bot !== 'object') throw new Error('create() must return an object like { name, kick(ctx), dive(ctx) }.');
      if (typeof bot.kick !== 'function' && typeof bot.dive !== 'function') {
        throw new Error('The bot needs at least a kick(ctx) or a dive(ctx) method.');
      }
      return bot;
    };

    PA.botInfo = function (bot) {
      return {
        name: String(bot.name || 'Unnamed bot').slice(0, 28),
        author: bot.author ? String(bot.author).slice(0, 40) : '',
        description: bot.description ? String(bot.description).slice(0, 200) : '',
        hasKick: typeof bot.kick === 'function',
        hasDive: typeof bot.dive === 'function'
      };
    };

    // A short check run: builds the bot and lets it play a few shootouts against a
    // random opponent. Used by the Lab and by the tests.
    PA.probe = function (factory, rules, seed) {
      var out = { ok: false, error: null, info: null, warnings: [] };
      var bot;
      try { bot = PA.makeBot(factory, rules); } catch (e) {
        out.error = { phase: 'create', message: e && e.message ? e.message : String(e), stack: e && e.stack ? String(e.stack) : '' };
        return out;
      }
      out.info = PA.botInfo(bot);
      if (!out.info.hasKick) out.warnings.push('no_kick');
      if (!out.info.hasDive) out.warnings.push('no_dive');
      var rnd = { name: 'Probe', bot: { kick: function (c) { return c.rng.int(6); }, dive: function (c) { return c.rng.int(6); } } };
      var r = playMatch({ a: { name: out.info.name, bot: bot }, b: rnd, rules: rules, seed: seed || 'probe', shootouts: 6 });
      if (r.faults[0] > 0) out.warnings.push('faults');
      out.faults = r.faults[0];
      out.faultNotes = r.faultNotes[0];
      out.avgCallMs = r.avgCallMs[0];
      out.ok = true;
      return out;
    };

    // Registry of bots shipped with the project (js files in /bots and /community/bots).
    PA.bots = [];
    PA.registerBot = function (meta, factory) {
      if (!meta || !meta.id) throw new Error('registerBot: meta.id is required');
      if (typeof factory !== 'function') throw new Error('registerBot: the second argument must be the create(env) function');
      for (var i = 0; i < PA.bots.length; i++) {
        if (PA.bots[i].id === meta.id) throw new Error('registerBot: duplicate bot id "' + meta.id + '"');
      }
      var entry = {
        id: String(meta.id), name: String(meta.name || meta.id), author: String(meta.author || ''),
        emoji: meta.emoji || '\uD83E\uDD16', level: meta.level || 1, group: meta.group || 'classic',
        blurb: meta.blurb || {}, factory: factory, source: factory.toString()
      };
      PA.bots.push(entry);
      return entry;
    };
    PA.getBot = function (id) {
      for (var i = 0; i < PA.bots.length; i++) if (PA.bots[i].id === id) return PA.bots[i];
      return null;
    };

    // ---------------------------------------------------------------- tournament maths
    PA.tournament = {
      // every pair once: [[0,1],[0,2],...]
      pairs: function (n) {
        var out = [];
        for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) out.push([i, j]);
        return out;
      },
      // bots: [{id, name}], matches: [{i, j, result}] (result from playMatch, i = side 0)
      aggregate: function (bots, matches, value) {
        var zero = function () { return [0, 0, 0, 0, 0, 0]; };
        var rows = bots.map(function (b, idx) {
          return {
            index: idx, id: b.id, name: b.name, matches: 0, wins: 0, losses: 0, ties: 0,
            shootoutWins: 0, shootoutLosses: 0, goalsFor: 0, goalsAgainst: 0,
            kicks: 0, faced: 0, saves: 0, misses: 0, faults: 0,
            kickHist: zero(), diveHist: zero()
          };
        });
        var matrix = bots.map(function () { return bots.map(function () { return null; }); });
        matches.forEach(function (m) {
          var r = m.result, sides = [rows[m.i], rows[m.j]], z;
          for (var s = 0; s < 2; s++) {
            var row = sides[s], o = 1 - s;
            row.matches++;
            if (r.wins[s] > r.wins[o]) row.wins++; else if (r.wins[s] < r.wins[o]) row.losses++; else row.ties++;
            row.shootoutWins += r.wins[s]; row.shootoutLosses += r.wins[o];
            row.goalsFor += r.goals[s]; row.goalsAgainst += r.goals[o];
            row.kicks += r.kicks[s]; row.faced += r.kicks[o];
            row.saves += r.saves[s]; row.misses += r.misses[s];
            row.faults += r.faults[s];
            for (z = 0; z < 6; z++) { row.kickHist[z] += r.kickHist[s][z]; row.diveHist[z] += r.diveHist[s][z]; }
          }
          matrix[m.i][m.j] = r.wins[0] / r.shootouts;
          matrix[m.j][m.i] = r.wins[1] / r.shootouts;
        });
        rows.forEach(function (row) {
          var so = row.shootoutWins + row.shootoutLosses;
          row.winRate = so ? row.shootoutWins / so : 0;
          row.scoreRate = row.kicks ? row.goalsFor / row.kicks : 0;
          row.concedeRate = row.faced ? row.goalsAgainst / row.faced : 0;
          // how much better than the equilibrium baseline this bot scores / defends
          row.kickEdge = row.scoreRate - value;
          row.keepEdge = value - row.concedeRate;
          row.points = row.wins * 2 + row.ties;
        });
        var sorted = rows.slice().sort(function (a, b) {
          return (b.points - a.points) || (b.shootoutWins - a.shootoutWins) ||
            ((b.goalsFor - b.goalsAgainst) - (a.goalsFor - a.goalsAgainst)) || (a.index - b.index);
        });
        return { rows: sorted, matrix: matrix, value: value };
      }
    };

    // ---------------------------------------------------------------- small statistics
    PA.stats = {
      // counts per zone from a list of zones
      histogram: function (zones) {
        var h = [0, 0, 0, 0, 0, 0];
        for (var i = 0; i < zones.length; i++) if (zones[i] >= 0 && zones[i] < 6) h[zones[i]]++;
        return h;
      },
      // 0 = always the same zone, 1 = perfectly even over all six
      entropy01: function (counts) {
        var total = 0, i;
        for (i = 0; i < counts.length; i++) total += counts[i];
        if (total <= 0) return 0;
        var h = 0;
        for (i = 0; i < counts.length; i++) {
          if (counts[i] > 0) { var p = counts[i] / total; h -= p * Math.log(p); }
        }
        return h / Math.log(counts.length);
      },
      // share of choices that repeated the previous one (fair random: 1/6)
      repeatRate: function (seq) {
        if (seq.length < 2) return 0;
        var same = 0;
        for (var i = 1; i < seq.length; i++) if (seq[i] === seq[i - 1]) same++;
        return same / (seq.length - 1);
      }
    };
  }

  var PA = root.PA || (root.PA = {});
  PA.sources = PA.sources || {};
  PA.sources.core = '(' + core.toString() + ')(PA);';
  core(PA);
  if (typeof module !== 'undefined' && module.exports) module.exports = PA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
