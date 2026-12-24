/*!
 * Penalty Arena - rulesets
 *
 * A ruleset is pure data. Want a new kind of match (a snowstorm, a tiny goal, a
 * keeper with long arms)? Add an entry to the list below and open a pull request.
 *
 *   miss[k]    chance that a shot aimed at zone k goes off target
 *   save[k][d] chance that a keeper diving to zone d stops an on-target shot at zone k
 *
 * Zones (row by row, top first):   0 TL   1 TC   2 TR
 *                                  3 BL   4 BC   5 BR
 *
 * P(goal) = (1 - miss[k]) * (1 - save[k][d]). The Equilibrium bot solves the new game
 * by itself, so every ruleset automatically has a "perfect" opponent.
 * These numbers are made up for fun, they are not real football statistics.
 */
(function (root) {
  'use strict';

  var PA = root.PA || (root.PA = {});

  var CLASSIC_SAVE = [
    //  TL    TC    TR    BL    BC    BR   <- the keeper dives to ...
    [0.52, 0.06, 0.00, 0.24, 0.02, 0.00], // shot at TL
    [0.22, 0.70, 0.22, 0.08, 0.42, 0.08], // shot at TC
    [0.00, 0.06, 0.52, 0.00, 0.02, 0.24], // shot at TR
    [0.28, 0.03, 0.00, 0.64, 0.03, 0.00], // shot at BL
    [0.06, 0.18, 0.06, 0.22, 0.82, 0.22], // shot at BC
    [0.00, 0.03, 0.28, 0.00, 0.03, 0.64]  // shot at BR
  ];
  var CLASSIC_MISS = [0.15, 0.07, 0.15, 0.04, 0.02, 0.04];

  function scaled(matrix, k) {
    return matrix.map(function (row) { return row.map(function (v) { return Math.round(v * k * 100) / 100; }); });
  }

  var list = [
    {
      id: 'classic',
      name: { en: 'Classic', tr: 'Klasik' },
      blurb: {
        en: 'Dry pitch, decent keeper. Corners are risky but hard to reach, the middle is safe unless the keeper stays.',
        tr: 'Kuru zemin, iyi bir kaleci. Köşeler riskli ama zor kurtarılır, orta güvenli ama kaleci beklerse biter.'
      },
      miss: CLASSIC_MISS,
      save: CLASSIC_SAVE
    },
    {
      id: 'rainy',
      name: { en: 'Rainy night', tr: 'Yağmurlu gece' },
      blurb: {
        en: 'Slippery grass: more shots go astray, and the keeper slides short. Nobody dares the top corners.',
        tr: 'Kaygan çim: şutlar daha sık yan çıkar, kaleci de kısa kalır. Üst köşeyi kimse denemez.'
      },
      miss: CLASSIC_MISS.map(function (m) { return Math.round((m * 1.5 + 0.02) * 100) / 100; }),
      save: scaled(CLASSIC_SAVE, 0.85)
    },
    {
      id: 'rookie',
      name: { en: 'Rookie keeper', tr: 'Çaylak kaleci' },
      blurb: {
        en: 'The regular keeper is injured. The substitute saves a lot less, so goals are easy and every mistake hurts.',
        tr: 'Asıl kaleci sakat, yedek çok daha az kurtarıyor. Goller kolay, her hata pahalı.'
      },
      miss: CLASSIC_MISS,
      save: scaled(CLASSIC_SAVE, 0.7)
    },
    {
      id: 'windy',
      name: { en: 'Crosswind', tr: 'Yan rüzgar' },
      blurb: {
        en: 'A strong wind blows from left to right. Shots to the right drift wide, shots to the left are pushed back in. The balance tips to one side.',
        tr: 'Soldan sağa sert rüzgar var. Sağa giden şutlar dışarı kayıyor, sola gidenler içeri itiliyor. Denge bir yana kayar.'
      },
      miss: [0.09, 0.07, 0.24, 0.03, 0.02, 0.09],
      save: CLASSIC_SAVE
    }
  ];

  var cache = {};
  PA.rulesets = {
    list: list,
    ids: function () { return list.map(function (r) { return r.id; }); },
    def: function (id) {
      for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return list[0];
    },
    // validated, frozen rules object ready for the engine
    get: function (id) {
      var d = PA.rulesets.def(id);
      if (!cache[d.id]) cache[d.id] = PA.makeRules({ id: d.id, miss: d.miss, save: d.save });
      return cache[d.id];
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
