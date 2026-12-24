// Copycat - repeats the opponent's last move.
// ctx.theirDives = every zone the opponent dived to (useful when you kick),
// ctx.theirKicks = every zone the opponent shot at (useful when you keep).
PA.registerBot({
  id: 'copycat',
  name: 'Copycat',
  author: 'Penalty Arena',
  emoji: '\uD83E\uDD9C',
  level: 2,
  blurb: {
    en: 'Copies your last move. Easy to fool once you notice.',
    tr: 'Senin son hamlenin aynısını yapar. Fark edince kandırması kolay.'
  }
}, function create(env) {
  return {
    name: 'Copycat',
    kick(ctx) {
      const d = ctx.theirDives;
      return d.length ? d[d.length - 1] : ctx.rng.int(6);
    },
    dive(ctx) {
      const k = ctx.theirKicks;
      return k.length ? k[k.length - 1] : ctx.rng.int(6);
    }
  };
});
