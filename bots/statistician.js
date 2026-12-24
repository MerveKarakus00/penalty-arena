// Statistician - "fictitious play". It counts what the opponent has done so far and
// answers with the best reply to those habits.
//
//   env.rules.goal[kick][dive] is the chance of a goal for every pair of zones.
//   A kicker wants it high, a keeper wants it low.
//
// Against a predictable opponent this is deadly. Against a good mixed strategy it
// gains nothing, and a clever opponent can turn its habit of "best reply" against it.
PA.registerBot({
  id: 'statistician',
  name: 'Statistician',
  author: 'Penalty Arena',
  emoji: '\uD83D\uDCCA',
  level: 3,
  blurb: {
    en: 'Counts everything you do and answers with the best reply to your habits.',
    tr: 'Yaptığın her şeyi sayar, alışkanlıklarına en iyi cevabı verir.'
  }
}, function create(env) {
  const G = env.rules.goal;
  const diveCounts = [0, 0, 0, 0, 0, 0]; // what the opponent did while I kicked
  const kickCounts = [0, 0, 0, 0, 0, 0]; // what the opponent did while I kept
  let seenDives = 0;
  let seenKicks = 0;

  // best reply to the observed counts (+1 each, so it starts neutral)
  function bestReply(role, counts, rng) {
    let bestScore = role === 'kick' ? -Infinity : Infinity;
    let best = [];
    for (let z = 0; z < 6; z++) {
      let score = 0;
      for (let o = 0; o < 6; o++) {
        score += (counts[o] + 1) * (role === 'kick' ? G[z][o] : G[o][z]);
      }
      if (Math.abs(score - bestScore) < 1e-9) {
        best.push(z);
      } else if (role === 'kick' ? score > bestScore : score < bestScore) {
        bestScore = score;
        best = [z];
      }
    }
    return rng.pick(best);
  }

  return {
    name: 'Statistician',
    kick(ctx) {
      for (; seenDives < ctx.theirDives.length; seenDives++) diveCounts[ctx.theirDives[seenDives]]++;
      return bestReply('kick', diveCounts, ctx.rng);
    },
    dive(ctx) {
      for (; seenKicks < ctx.theirKicks.length; seenKicks++) kickCounts[ctx.theirKicks[seenKicks]]++;
      return bestReply('dive', kickCounts, ctx.rng);
    }
  };
});
