// Lefty - the simplest bot there is. Great as a first example to read.
//
// A bot file registers itself with PA.registerBot(meta, create).
// create(env) is called once per match and returns { name, kick(ctx), dive(ctx) }.
// kick(ctx) must return the zone to shoot at, dive(ctx) the zone to dive to:
//
//     0 TL   1 TC   2 TR
//     3 BL   4 BC   5 BR
PA.registerBot({
  id: 'lefty',
  name: 'Lefty',
  author: 'Penalty Arena',
  emoji: '\uD83D\uDC48',
  level: 1,
  blurb: {
    en: 'Always shoots top-left and always dives bottom-left. Loyal, if not clever.',
    tr: 'Hep sol üst köşeye vurur, hep sol alta uzanır. Sadık ama pek akıllı değil.'
  }
}, function create(env) {
  return {
    name: 'Lefty',
    kick(ctx) { return 0; }, // top-left, every single time
    dive(ctx) { return 3; }  // bottom-left, every single time
  };
});
