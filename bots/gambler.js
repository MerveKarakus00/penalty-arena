// Gambler - people who try to "be random" almost never repeat themselves, because a
// repeat feels non-random. Real randomness repeats 1 time in 6. This bot makes the
// same mistake: it avoids the zones it has just used.
PA.registerBot({
  id: 'gambler',
  name: 'Gambler',
  author: 'Penalty Arena',
  emoji: '\uD83C\uDFB0',
  level: 2,
  blurb: {
    en: 'Thinks it is being random, so it never goes back to a zone it just used.',
    tr: 'Rastgele davrandığını sanır, bu yüzden az önce kullandığı bölgeye dönmez.'
  }
}, function create(env) {
  function fresh(ctx, mine) {
    const recent = mine.slice(-2);
    const options = [];
    for (let z = 0; z < 6; z++) if (recent.indexOf(z) < 0) options.push(z);
    return ctx.rng.pick(options);
  }
  return {
    name: 'Gambler',
    kick(ctx) { return fresh(ctx, ctx.myKicks); },
    dive(ctx) { return fresh(ctx, ctx.myDives); }
  };
});
