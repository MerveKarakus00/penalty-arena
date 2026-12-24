// The bots that ship with Penalty Arena. index.html and the tests load these files in
// this order (it is also the order they appear in the menus).
(function (root) {
  'use strict';
  var PA = root.PA || (root.PA = {});
  PA.botFiles = PA.botFiles || [];
  PA.botFiles.push(
    'bots/lefty.js',
    'bots/coin-flip.js',
    'bots/metronome.js',
    'bots/copycat.js',
    'bots/streaky.js',
    'bots/gambler.js',
    'bots/sniper.js',
    'bots/statistician.js',
    'bots/pattern-spotter.js',
    'bots/regret.js',
    'bots/mind-reader.js',
    'bots/equilibrium.js'
  );
  if (typeof module !== 'undefined' && module.exports) module.exports = PA.botFiles;
})(typeof globalThis !== 'undefined' ? globalThis : this);
