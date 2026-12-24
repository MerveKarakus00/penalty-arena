// Metronome - walks through the zones in a fixed order. Perfectly regular, so any bot
// that looks for patterns will find it quickly.
PA.registerBot({
  id: 'metronome',
  name: 'Metronome',
  author: 'Penalty Arena',
  emoji: '\uD83E\uDD41',
  level: 1,
  blurb: {
    en: 'Walks through the six zones in order, then starts over.',
    tr: 'Altı bölgeyi sırayla gezer, sonra başa döner.'
  }
}, function create(env) {
  // state you keep in create() lives for one match
  let kicks = 0;
  let dives = 0;
  return {
    name: 'Metronome',
    kick(ctx) { return kicks++ % 6; },
    dive(ctx) { return (dives++ + 3) % 6; }
  };
});
