// Streaky - "win-stay, lose-shift": if the last attempt worked, do it again,
// otherwise change. A very human way to (not) play, and a classic in game theory.
// ctx.history holds every kick of the match: { role, kick, dive, result, shootout }.
PA.registerBot({
  id: 'streaky',
  name: 'Streaky',
  author: 'Penalty Arena',
  emoji: '\uD83D\uDD25',
  level: 2,
  blurb: {
    en: 'If it worked, do it again. If not, try something else.',
    tr: 'İşe yaradıysa aynısını yapar, yaramadıysa başka bir şey dener.'
  }
}, function create(env) {
  // most recent entry of the history where I had the given role
  function lastWithRole(history, role) {
    for (let i = history.length - 1; i >= 0; i--) if (history[i].role === role) return history[i];
    return null;
  }
  function otherThan(ctx, z) {
    let n = ctx.rng.int(5);
    return n >= z ? n + 1 : n;
  }
  return {
    name: 'Streaky',
    kick(ctx) {
      const last = lastWithRole(ctx.history, 'kick');
      if (!last) return ctx.rng.int(6);
      return last.result === 'goal' ? last.kick : otherThan(ctx, last.kick);
    },
    dive(ctx) {
      const last = lastWithRole(ctx.history, 'dive');
      if (!last) return ctx.rng.int(6);
      return last.result === 'saved' ? last.dive : otherThan(ctx, last.dive);
    }
  };
});
