/*!
 * Penalty Arena - bot templates for the Lab
 *
 * Each template is a complete, working bot in the Lab format: a script that defines
 * create(env). The comments are the documentation, so they stay in English.
 * Want to add one? Put it in this list and open a pull request.
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  var PA = root.PA || (root.PA = {});

  var starter = [
    '// Your first bot. The Lab runs this file as a script: it must define create(env).',
    '//',
    '// Zones are numbers, row by row, top first:',
    '//      0 = top left     1 = top centre     2 = top right',
    '//      3 = bottom left  4 = bottom centre  5 = bottom right',
    '//',
    '// kick(ctx) is called when your bot shoots, dive(ctx) when it keeps goal.',
    '// Both return a zone number (0-5). Use ctx.rng instead of Math.random().',
    'function create(env) {',
    '  return {',
    "    name: 'My First Bot',",
    "    author: 'Your name',",
    "    description: 'Shoots and dives anywhere, with equal chances.',",
    '',
    '    kick(ctx) {',
    '      return ctx.rng.int(6);          // a random zone, 0 to 5',
    '    },',
    '',
    '    dive(ctx) {',
    '      return ctx.rng.int(6);',
    '    }',
    '  };',
    '}',
    ''
  ].join('\n');

  var copy = [
    '// Mirror: shoots where the opponent keeper dived last time, dives where the opponent',
    '// shot last time. Before the first kick there is nothing to copy, so it picks at random.',
    'function create(env) {',
    '  return {',
    "    name: 'Mirror',",
    "    author: 'Your name',",
    "    description: 'Copies the last zone the opponent used.',",
    '',
    '    kick(ctx) {',
    '      // ctx.theirDives: every zone the opponent keeper has dived to so far',
    '      var d = ctx.theirDives.length ? ctx.theirDives[ctx.theirDives.length - 1] : null;',
    '      return d === null ? ctx.rng.int(6) : d;',
    '    },',
    '',
    '    dive(ctx) {',
    '      // ctx.theirKicks: every zone the opponent has shot at so far',
    '      var k = ctx.theirKicks.length ? ctx.theirKicks[ctx.theirKicks.length - 1] : null;',
    '      return k === null ? ctx.rng.int(6) : k;',
    '    }',
    '  };',
    '}',
    ''
  ].join('\n');

  var counter = [
    '// Counter: counts where the opponent likes to go and goes against it.',
    '// ctx.theirKicks = every zone the opponent has shot at, ctx.theirDives = every dive.',
    'function counts(list) {',
    '  var c = [1, 1, 1, 1, 1, 1];          // start at 1 so that nothing is impossible',
    '  for (var i = 0; i < list.length; i++) c[list[i]]++;',
    '  return c;',
    '}',
    '',
    'function create(env) {',
    '  return {',
    "    name: 'Counter',",
    "    author: 'Your name',",
    "    description: 'Dives to the zone the opponent shoots at most, shoots where the keeper dives least.',",
    '',
    '    dive(ctx) {',
    '      var c = counts(ctx.theirKicks), best = 0;',
    '      for (var z = 1; z < 6; z++) if (c[z] > c[best]) best = z;',
    '      return best;',
    '    },',
    '',
    '    kick(ctx) {',
    '      var c = counts(ctx.theirDives), best = 0;',
    '      for (var z = 1; z < 6; z++) if (c[z] < c[best]) best = z;',
    '      return best;',
    '    }',
    '  };',
    '}',
    ''
  ].join('\n');

  var streak = [
    '// Hot hand: sticks with a zone that scored, changes after a failure.',
    '// ctx.last = { role, kick, dive, result } of the previous kick, or null at the start.',
    'function create(env) {',
    '  return {',
    "    name: 'Hot Hand',",
    "    author: 'Your name',",
    "    description: 'Win-stay, lose-shift.',",
    '',
    '    kick(ctx) {',
    '      var mine = ctx.myKicks;',
    '      if (!mine.length) return ctx.rng.int(6);',
    '      var lastZone = mine[mine.length - 1];',
    "      var scored = ctx.history.length && lastKickWasGoal(ctx);",
    '      return scored ? lastZone : ctx.rng.int(6);',
    '    },',
    '',
    '    dive(ctx) {',
    '      return ctx.rng.int(6);',
    '    }',
    '  };',
    '}',
    '',
    'function lastKickWasGoal(ctx) {',
    '  for (var i = ctx.history.length - 1; i >= 0; i--) {',
    "    if (ctx.history[i].role === 'kick') return ctx.history[i].result === 'goal';",
    '  }',
    '  return false;',
    '}',
    ''
  ].join('\n');

  var mixed = [
    '// Game theory: env.equilibrium() solves the current ruleset and gives the best',
    '// possible mixed strategy: { value, kick: [6 chances], dive: [6 chances] }.',
    '// Playing it makes you impossible to exploit. You will not win by much, but',
    '// nobody can beat you either. Try to improve on it against a specific opponent!',
    'function create(env) {',
    '  var eq = env.equilibrium();',
    '  return {',
    "    name: 'Nash Fan',",
    "    author: 'Your name',",
    "    description: 'Plays the equilibrium mix of the current ruleset.',",
    '',
    '    kick(ctx) {',
    '      return ctx.rng.weighted(eq.kick);',
    '    },',
    '',
    '    dive(ctx) {',
    '      return ctx.rng.weighted(eq.dive);',
    '    }',
    '  };',
    '}',
    ''
  ].join('\n');

  PA.templates = [
    { id: 'starter', code: starter, name: { en: 'Starter (random)', tr: 'Başlangıç (rastgele)' } },
    { id: 'mirror', code: copy, name: { en: 'Mirror (copy the opponent)', tr: 'Ayna (rakibi taklit et)' } },
    { id: 'counter', code: counter, name: { en: 'Counter (count and counter)', tr: 'Sayıcı (say ve karşı koy)' } },
    { id: 'hot', code: streak, name: { en: 'Hot hand (win-stay)', tr: 'Sıcak el (kazanırsan sürdür)' } },
    { id: 'nash', code: mixed, name: { en: 'Equilibrium mix', tr: 'Denge karışımı' } }
  ];

  if (typeof module !== 'undefined' && module.exports) module.exports = PA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
