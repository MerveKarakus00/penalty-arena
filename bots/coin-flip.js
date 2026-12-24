// Coin Flip - every zone is equally likely. ctx.rng is a seeded random generator:
// the same seed always gives the same match, so prefer it over Math.random().
PA.registerBot({
  id: 'coin-flip',
  name: 'Coin Flip',
  author: 'Penalty Arena',
  emoji: '\uD83E\uDE99',
  level: 1,
  blurb: {
    en: 'Throws a six-sided coin every time. No plan, no pattern.',
    tr: 'Her seferinde altı yüzlü bir yazı tura atar. Plan yok, desen yok.'
  }
}, function create(env) {
  return {
    name: 'Coin Flip',
    kick(ctx) { return ctx.rng.int(6); },
    dive(ctx) { return ctx.rng.int(6); }
  };
});
