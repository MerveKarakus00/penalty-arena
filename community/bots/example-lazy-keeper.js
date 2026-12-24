// Example community bot: copy this file, rename it (handle-botname.js), change the
// id, name, author and the strategy, then add the path to community/manifest.js.
//
// Rules for a community bot file:
//   - call PA.registerBot(meta, create) exactly once
//   - create(env) must be self-contained: no variables from outside the function
//     (it is turned into text and run in a sandboxed worker)
//   - only use ctx.rng for randomness (same seed -> same match)
PA.registerBot({
  id: 'lazy-keeper',
  name: 'Lazy Keeper',
  author: 'Penalty Arena (example)',
  emoji: '\uD83D\uDE34',
  level: 1,
  group: 'community',
  blurb: {
    en: 'Barely moves: stays in the middle 70% of the time. Shoots wherever.',
    tr: 'Pek kıpırdamaz: zamanın %70\'inde ortada bekler. Şutu nereye gelirse.'
  }
}, function create(env) {
  return {
    name: 'Lazy Keeper',
    author: 'Penalty Arena (example)',
    kick(ctx) {
      return ctx.rng.int(6);
    },
    dive(ctx) {
      // 70%: stay in the middle (zones 1 and 4), otherwise any zone
      if (ctx.rng.chance(0.7)) return ctx.rng.pick([1, 4]);
      return ctx.rng.int(6);
    }
  };
});
