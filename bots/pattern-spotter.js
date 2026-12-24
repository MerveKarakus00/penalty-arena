// Pattern Spotter - looks for "after A, she usually does B".
// It keeps a table of how often each zone followed each other zone (a first-order
// Markov chain), predicts the opponent's next zone and plays the best reply.
PA.registerBot({
  id: 'pattern-spotter',
  name: 'Pattern Spotter',
  author: 'Penalty Arena',
  emoji: '\uD83D\uDD0E',
  level: 4,
  blurb: {
    en: 'Looks for "after X she usually does Y" patterns, and cashes in.',
    tr: '"X\'ten sonra genelde Y yapıyor" kalıplarını arar ve bunlardan faydalanır.'
  }
}, function create(env) {
  const G = env.rules.goal;

  function makeModel() {
    const after = []; // after[a][b] = how often b followed a
    for (let i = 0; i < 6; i++) after.push([0, 0, 0, 0, 0, 0]);
    const freq = [0, 0, 0, 0, 0, 0];
    let seen = 0;
    return {
      learn(seq) {
        for (; seen < seq.length; seen++) {
          freq[seq[seen]]++;
          if (seen > 0) after[seq[seen - 1]][seq[seen]]++;
        }
      },
      // probability of every zone for the next move
      predict(seq) {
        const last = seq.length ? seq[seq.length - 1] : -1;
        const p = [];
        let total = 0;
        for (let z = 0; z < 6; z++) {
          const v = (last >= 0 ? after[last][z] * 3 : 0) + freq[z] * 0.5 + 0.2;
          p.push(v);
          total += v;
        }
        return p.map((v) => v / total);
      }
    };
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

  const dives = makeModel(); // learns the opponent's dives (for my kicks)
  const kicks = makeModel(); // learns the opponent's kicks (for my dives)
  return {
    name: 'Pattern Spotter',
    kick(ctx) {
      dives.learn(ctx.theirDives);
      return bestReply('kick', dives.predict(ctx.theirDives), ctx.rng);
    },
    dive(ctx) {
      kicks.learn(ctx.theirKicks);
      return bestReply('dive', kicks.predict(ctx.theirKicks), ctx.rng);
    }
  };
});
