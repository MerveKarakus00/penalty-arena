// Regret Learner - "regret matching+".
// After every kick it asks: "how much better would another choice have done against
// what the opponent actually did?" and adds that to a running regret per zone. It then
// plays each zone in proportion to its regret. In a two-player zero-sum game like this
// one, such a player drifts towards the equilibrium, and picks off weak opponents on
// the way. It starts with no clue (all zones equally likely).
PA.registerBot({
  id: 'regret',
  name: 'Regret Learner',
  author: 'Penalty Arena',
  emoji: '\uD83C\uDF00',
  level: 4,
  blurb: {
    en: 'Learns from its regrets. Starts clueless, drifts towards perfect play and punishes weak opponents on the way.',
    tr: 'Pişmanlıklarından öğrenir. Önce bilgisizdir, sonra kusursuz oyuna yaklaşır, yolda zayıf rakipleri cezalandırır.'
  }
}, function create(env) {
  const G = env.rules.goal;
  const kickRegret = [0, 0, 0, 0, 0, 0];
  const diveRegret = [0, 0, 0, 0, 0, 0];
  let seen = 0;

  function learn(history) {
    for (; seen < history.length; seen++) {
      const e = history[seen];
      const got = G[e.kick][e.dive];
      for (let a = 0; a < 6; a++) {
        if (e.role === 'kick') {
          // I kicked at e.kick; what if I had kicked at a instead? (a kicker wants a goal)
          kickRegret[a] = Math.max(0, kickRegret[a] + G[a][e.dive] - got);
        } else {
          // I dived to e.dive; what if I had dived to a? (a keeper wants no goal)
          diveRegret[a] = Math.max(0, diveRegret[a] + got - G[e.kick][a]);
        }
      }
    }
  }

  return {
    name: 'Regret Learner',
    // rng.weighted() picks an index in proportion to the weights (uniform if all are 0)
    kick(ctx) { learn(ctx.history); return ctx.rng.weighted(kickRegret); },
    dive(ctx) { learn(ctx.history); return ctx.rng.weighted(diveRegret); }
  };
});
