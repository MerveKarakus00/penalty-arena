// Equilibrium - the mathematically perfect player.
//
// A penalty kick is a zero-sum game: what the kicker wins, the keeper loses. For such
// games von Neumann proved that a mixed strategy exists that nobody can exploit
// (the "minimax" or Nash equilibrium). env.equilibrium() solves it for the current
// ruleset with the simplex method. The bot just rolls dice with those probabilities.
//
// Result: whatever you do, it expects to concede no more than the game's value when
// keeping, and to score at least that when kicking. You cannot beat it on average.
// You can only beat everybody else more clearly than it does.
PA.registerBot({
  id: 'equilibrium',
  name: 'Equilibrium',
  author: 'Penalty Arena',
  emoji: '\u2696\uFE0F',
  level: 5,
  blurb: {
    en: 'Plays the mathematically perfect mix. Cannot be exploited, so on average it cannot lose.',
    tr: 'Matematiksel olarak kusursuz karışımı oynar. Sömürülemez, ortalamada kaybetmez.'
  }
}, function create(env) {
  const eq = env.equilibrium(); // { value, kick: [6 probabilities], dive: [6 probabilities] }
  return {
    name: 'Equilibrium',
    kick(ctx) { return ctx.rng.weighted(eq.kick); },
    dive(ctx) { return ctx.rng.weighted(eq.dive); }
  };
});
