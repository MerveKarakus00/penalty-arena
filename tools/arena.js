#!/usr/bin/env node
'use strict';
/*
 * Penalty Arena from the command line.
 *
 *   node tools/arena.js                       tournament between all bots
 *   node tools/arena.js my-bot.js             ...with your bot added
 *   node tools/arena.js my-bot.js --versus    only your bot against everybody
 *
 * Options
 *   --shootouts 101    shootouts per match (odd numbers avoid ties)
 *   --seed pa          change it to get a different, but reproducible, tournament
 *   --rules classic    classic | rainy | rookie | windy
 *
 * Bot files may be in the Lab format (a script that defines function create(env) {...})
 * or in the community format (PA.registerBot(meta, function create(env) {...})).
 * Every match runs inside a vm context with a time limit, like the browser's worker.
 * (Node's vm is not a security boundary: do not run bots you have not read.)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const PA = require('./node-env.js');

function parseArgs(argv) {
  const opts = { files: [], shootouts: 101, seed: 'pa', rules: 'classic', versus: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--shootouts') opts.shootouts = parseInt(argv[++i], 10);
    else if (a === '--seed') opts.seed = argv[++i];
    else if (a === '--rules') opts.rules = argv[++i];
    else if (a === '--versus') opts.versus = true;
    else if (a === '-h' || a === '--help') opts.help = true;
    else if (a.startsWith('--')) throw new Error('Unknown option ' + a);
    else opts.files.push(a);
  }
  return opts;
}

// Read a bot file and decide how to run it.
function loadBotFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  if (/PA\s*\.\s*registerBot\s*\(/.test(text)) {
    let captured = null;
    const stub = { PA: { registerBot(meta, factory) { captured = { meta, factory }; } } };
    vm.runInNewContext(text, stub, { timeout: 2000, filename: file });
    if (!captured) throw new Error(file + ': PA.registerBot was never called');
    const m = captured.meta || {};
    return { id: m.id || path.basename(file, '.js'), name: m.name || path.basename(file, '.js'), form: 'expr', code: captured.factory.toString(), file };
  }
  return { id: path.basename(file, '.js'), name: path.basename(file, '.js'), form: 'body', code: text, file };
}

function runJob(entries, job, timeoutMs) {
  const built = PA.buildRunnerScript(entries);
  const ctx = vm.createContext({});
  try {
    vm.runInContext(built.script, ctx, { timeout: timeoutMs, filename: 'bots.js' });
  } catch (e) {
    const m = /bots\.js:(\d+)/.exec(String(e.stack));
    const where = m ? PA.mapScriptLine(parseInt(m[1], 10), built.segments) : null;
    const who = where ? entries[where.index].name + ' (line ' + where.line + ')' : 'a bot';
    throw new Error('Could not load ' + who + ': ' + e.message);
  }
  const json = vm.runInContext('JSON.stringify(PA.run(' + JSON.stringify(job) + '))', ctx, { timeout: timeoutMs });
  return JSON.parse(json);
}

function pct(x, d) { return (x * 100).toFixed(d == null ? 1 : d) + '%'; }
function signed(x) { return (x >= 0 ? '+' : '') + (x * 100).toFixed(1); }

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^[\s\S]*?\/\*\n/, '')); return; }
  const rulesDef = PA.rulesets.def(opts.rules);
  const rules = PA.rulesets.get(rulesDef.id);
  const value = PA.equilibrium(rules).value;

  const entries = PA.bots.map((b) => ({ id: b.id, name: b.name, form: 'expr', code: b.source }));
  const mine = opts.files.map(loadBotFile);
  mine.forEach((e) => entries.push(e));
  const jobRules = { id: rulesDef.id, miss: rulesDef.miss, save: rulesDef.save };

  // First check that every bot can be built and plays legal moves.
  entries.forEach((e, i) => {
    const out = runJob([e], { kind: 'probe', rules: jobRules, bot: 0, seed: 'probe' }, 5000);
    if (!out.ok) throw new Error(e.name + ': ' + out.error.message);
    if (!out.probe.ok) throw new Error(e.name + ': ' + out.probe.error.message);
    e.name = out.probe.info.name;
    if (out.probe.faults) console.warn('! ' + e.name + ' made ' + out.probe.faults + ' illegal moves in a short test: ' + (out.probe.faultNotes[0] || {}).message);
  });

  let pairs = PA.tournament.pairs(entries.length);
  if (opts.versus && mine.length) {
    const first = entries.length - mine.length;
    pairs = pairs.filter(([i, j]) => i >= first || j >= first);
  }
  const matches = [];
  const t0 = Date.now();
  pairs.forEach(([i, j], n) => {
    const job = { kind: 'match', rules: jobRules, a: 0, b: 1, seed: opts.seed + ':' + i + 'v' + j, shootouts: opts.shootouts };
    const out = runJob([entries[i], entries[j]], job, 60000);
    if (!out.ok) throw new Error(entries[i].name + ' vs ' + entries[j].name + ': ' + out.error.message);
    matches.push({ i, j, result: out.result });
    if (process.stderr.isTTY) process.stderr.write('\r' + (n + 1) + '/' + pairs.length + ' matches');
  });
  if (process.stderr.isTTY) process.stderr.write('\r' + ' '.repeat(30) + '\r');

  const agg = PA.tournament.aggregate(entries, matches, value);
  console.log('\nPenalty Arena - ' + rulesDef.name.en + ' rules, ' + opts.shootouts + ' shootouts per match, seed "' + opts.seed + '"');
  console.log('Equilibrium value (what perfect play scores per kick): ' + pct(value) + '   [' + ((Date.now() - t0) / 1000).toFixed(1) + ' s]\n');
  const head = ['#', 'Bot', 'Won-Lost', 'Shootouts', 'Goals', 'Scores', 'Concedes', 'Kick edge', 'Keep edge'];
  const rowsOut = agg.rows.map((r, k) => [
    String(k + 1), r.name, r.wins + '-' + r.losses + (r.ties ? '-' + r.ties : ''), pct(r.winRate), r.goalsFor + ':' + r.goalsAgainst,
    pct(r.scoreRate), pct(r.concedeRate), signed(r.kickEdge), signed(r.keepEdge)
  ]);
  const widths = head.map((h, c) => Math.max(h.length, ...rowsOut.map((r) => r[c].length)));
  const line = (cells) => cells.map((c, i) => (i === 1 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ');
  console.log(line(head));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  rowsOut.forEach((r) => console.log(line(r)));
  console.log('\nEdges are in percentage points above the equilibrium baseline: how much better than perfect-but-passive play the bot scores (kicking) or defends (keeping).');
}

try { main(); } catch (e) { console.error('Error: ' + e.message); process.exit(1); }
