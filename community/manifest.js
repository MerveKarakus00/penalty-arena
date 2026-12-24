// Community bots. To add yours: put your file in community/bots/ and add its path here
// (one line, keep the list sorted). See CONTRIBUTING.md. The tests check every bot
// listed here automatically.
(function (root) {
  'use strict';
  var PA = root.PA || (root.PA = {});
  PA.botFiles = PA.botFiles || [];
  PA.botFiles.push(
    'community/bots/example-lazy-keeper.js'
  );
  if (typeof module !== 'undefined' && module.exports) module.exports = PA.botFiles;
})(typeof globalThis !== 'undefined' ? globalThis : this);
