// Mind Reader - an ensemble of predictors with a safety net.
//
// For each of the opponent's two roles it keeps seven predictors of the next zone:
// overall frequency, recent frequency, "what follows the last zone", "what follows the
// last two zones", "repeats", "keeps stepping the same distance" and plain uniform.
// Each predictor is scored by how well it has predicted recently (discounted
// log-likelihood). The bot compares the best predictor with the uniform one:
//   - clear evidence of a pattern -> play the best reply to the weighted forecast,
//   - no evidence                 -> play the equilibrium mix, which cannot be exploited.
// So it hunts for patterns, but does not get hurt by an opponent who has none.
PA.registerBot({
  id: 'mind-reader',
  name: 'Mind Reader',
  author: 'Penalty Arena',
  emoji: '\uD83D\uDD2E',
  level: 5,
  blurb: {
    en: 'Runs several predictors at once, bets on the one that works, and plays safe when you are unpredictable.',
    tr: 'Aynı anda birkaç tahmin yöntemi çalıştırır, tutanı seçer; sen tahmin edilemezsen güvenli oynar.'
  }
}, function create(env) {
  const G = env.rules.goal;
  const eq = env.equilibrium();
  const UNIFORM = [1 / 6, 1 / 6, 1 / 6, 1 / 6, 1 / 6, 1 / 6];
  const FORGET = 0.93;      // older evidence fades: about the last 15 moves count
  const N_PRED = 7;
  const UNIFORM_INDEX = 6;

  function norm(v) {
    let s = 0;
    for (let i = 0; i < v.length; i++) s += v[i];
    return v.map((x) => x / s);
  }
  function peak(z, mass) {
    const p = [];
    for (let i = 0; i < 6; i++) p.push(i === z ? mass : (1 - mass) / 5);
    return p;
  }

  // Everything one opponent role teaches us, updated one move at a time.
  function makeModel() {
    const m = {
      n: 0, last: -1, prev: -1,
      freq: [0, 0, 0, 0, 0, 0],
      recent: [],
      t1: [], t2: [],
      scores: new Array(N_PRED).fill(0),
      seen: 0
    };
    for (let i = 0; i < 6; i++) m.t1.push([0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < 36; i++) m.t2.push([0, 0, 0, 0, 0, 0]);
    return m;
  }

  // the seven forecasts for the opponent's next zone
  function forecasts(m) {
    const recentCounts = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < m.recent.length; i++) recentCounts[m.recent[i]]++;
    return [
      norm(m.freq.map((c) => c + 0.5)),
      norm(recentCounts.map((c) => c + 0.5)),
      m.last >= 0 ? norm(m.t1[m.last].map((c) => c + 0.4)) : UNIFORM,
      m.n >= 2 ? norm(m.t2[m.prev * 6 + m.last].map((c) => c + 0.3)) : UNIFORM,
      m.last >= 0 ? peak(m.last, 0.6) : UNIFORM,
      m.n >= 2 ? peak((((2 * m.last - m.prev) % 6) + 6) % 6, 0.6) : UNIFORM,
      UNIFORM
    ];
  }

  function learn(m, seq) {
    for (; m.seen < seq.length; m.seen++) {
      const x = seq[m.seen];
      const preds = forecasts(m); // what each predictor said before seeing x
      for (let i = 0; i < N_PRED; i++) m.scores[i] = FORGET * m.scores[i] + Math.log(preds[i][x]);
      m.freq[x]++;
      if (m.last >= 0) m.t1[m.last][x]++;
      if (m.n >= 2) m.t2[m.prev * 6 + m.last][x]++;
      m.recent.push(x);
      if (m.recent.length > 10) m.recent.shift();
      m.prev = m.last;
      m.last = x;
      m.n++;
    }
  }

  function bestReply(role, p, rng) {
    let bestScore = role === 'kick' ? -Infinity : Infinity;
    let best = [];
    for (let z = 0; z < 6; z++) {
      let score = 0;
      for (let o = 0; o < 6; o++) score += p[o] * (role === 'kick' ? G[z][o] : G[o][z]);
      if (Math.abs(score - bestScore) < 1e-9) {
        best.push(z);
      } else if (role === 'kick' ? score > bestScore : score < bestScore) {
        bestScore = score;
        best = [z];
      }
    }
    return rng.pick(best);
  }

  function play(role, m, seq, rng) {
    learn(m, seq);
    const preds = forecasts(m);
    let top = -Infinity;
    for (let i = 0; i < N_PRED; i++) if (m.scores[i] > top) top = m.scores[i];
    const advantage = top - m.scores[UNIFORM_INDEX]; // how much better than guessing?
    const confidence = Math.min(1, Math.max(0, (advantage - 2) / 4));
    if (!rng.chance(confidence)) return rng.weighted(role === 'kick' ? eq.kick : eq.dive);
    const mix = [0, 0, 0, 0, 0, 0];
    let wsum = 0;
    for (let i = 0; i < N_PRED; i++) {
      const w = Math.exp(m.scores[i] - top);
      wsum += w;
      for (let z = 0; z < 6; z++) mix[z] += w * preds[i][z];
    }
    return bestReply(role, mix.map((v) => v / wsum), rng);
  }

  const oppDives = makeModel(); // read while I kick
  const oppKicks = makeModel(); // read while I keep
  return {
    name: 'Mind Reader',
    kick(ctx) { return play('kick', oppDives, ctx.theirDives, ctx.rng); },
    dive(ctx) { return play('dive', oppKicks, ctx.theirKicks, ctx.rng); }
  };
});
