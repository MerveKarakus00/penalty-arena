// Sniper - goes for the corners. High reward when the keeper guesses wrong, but the
// top corners are risky (more shots miss) and the keeper can read a bot that never
// changes its mind.
PA.registerBot({
  id: 'sniper',
  name: 'Sniper',
  author: 'Penalty Arena',
  emoji: '\uD83C\uDFAF',
  level: 2,
  blurb: {
    en: 'Only aims at the top corners, and always dives to a corner, never stays in the middle.',
    tr: 'Sadece üst köşelere nişan alır, hep köşeye uzanır, ortada beklemez.'
  }
}, function create(env) {
  const TOP_CORNERS = [0, 2];
  const ALL_CORNERS = [0, 2, 3, 5];
  return {
    name: 'Sniper',
    kick(ctx) { return ctx.rng.pick(TOP_CORNERS); },
    dive(ctx) { return ctx.rng.pick(ALL_CORNERS); }
  };
});
