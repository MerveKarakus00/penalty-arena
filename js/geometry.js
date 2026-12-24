/*!
 * Penalty Arena - geometry
 *
 * Where things are on the 960 x 540 canvas. Pure functions, no drawing: the scene, the
 * mouse handling and the tests all share them.
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  var PA = root.PA || (root.PA = {});

  var W = 960, H = 540;
  // the goal mouth as the player sees it (front of the frame)
  var goal = { x0: 250, x1: 710, top: 168, bottom: 322 };
  var spot = { x: 480, y: 440 };
  var COLS = 3, ROWS = 2;

  function zoneRect(z) {
    var col = z % 3, row = Math.floor(z / 3);
    var w = (goal.x1 - goal.x0) / COLS, h = (goal.bottom - goal.top) / ROWS;
    return { x: goal.x0 + col * w, y: goal.top + row * h, w: w, h: h };
  }
  function zoneCenter(z) {
    var r = zoneRect(z);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }
  // zone under a point of the canvas, or -1. `slack` makes the edge of the goal easier to hit.
  function zoneAt(x, y, slack) {
    var s = slack || 0;
    if (x < goal.x0 - s || x > goal.x1 + s || y < goal.top - s || y > goal.bottom + s) return -1;
    var cx = Math.min(COLS - 1, Math.max(0, Math.floor((x - goal.x0) / ((goal.x1 - goal.x0) / COLS))));
    var cy = Math.min(ROWS - 1, Math.max(0, Math.floor((y - goal.top) / ((goal.bottom - goal.top) / ROWS))));
    return cy * 3 + cx;
  }

  // cheap deterministic hash -> [0, 1): keeps cosmetic choices (which way a missed shot
  // flies) identical every time the same kick is replayed.
  function hash01(a, b, c) {
    var h = (Math.imul(a + 1, 374761393) ^ Math.imul(b + 7, 668265263) ^ Math.imul(c + 13, 2147483647)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // How a kick looks. Pure decoration: the result itself always comes from the engine.
  //   goal   -> 'net'
  //   saved  -> 'catch' | 'parry' | 'punch'
  //   miss   -> 'wide' | 'over' | 'post' | 'bar'
  function flavorFor(rec) {
    var r = hash01(rec.n || 0, rec.kick, rec.dive);
    if (rec.result === 'goal') return 'net';
    if (rec.result === 'saved') return r < 0.4 ? 'catch' : (r < 0.8 ? 'parry' : 'punch');
    var row = Math.floor(rec.kick / 3), col = rec.kick % 3;
    if (row === 0 && col === 1) return r < 0.5 ? 'over' : 'bar';
    if (row === 0) return r < 0.34 ? 'over' : (r < 0.67 ? 'wide' : 'post');
    if (col === 1) return 'wide';
    return r < 0.6 ? 'wide' : 'post';
  }

  // The point of the canvas the ball is sent to. For a miss this may lie outside the goal.
  function targetPoint(rec) {
    var z = rec.kick, rect = zoneRect(z), col = z % 3, row = Math.floor(z / 3);
    var tx = col === 0 ? rect.x + rect.w * 0.26 : (col === 2 ? rect.x + rect.w * 0.74 : rect.x + rect.w * 0.5);
    var ty = row === 0 ? rect.y + rect.h * 0.34 : rect.y + rect.h * 0.7;
    if (rec.result !== 'miss') return { x: tx, y: ty, kind: 'in' };
    var flavor = flavorFor(rec);
    var side = col === 0 ? -1 : (col === 2 ? 1 : (hash01(rec.n || 0, 5, 5) < 0.5 ? -1 : 1));
    if (flavor === 'wide') return { x: side < 0 ? goal.x0 - 62 : goal.x1 + 62, y: ty, kind: 'wide', side: side };
    if (flavor === 'over') return { x: tx, y: goal.top - 78, kind: 'over', side: side };
    if (flavor === 'bar') return { x: tx, y: goal.top, kind: 'bar', side: side };
    return { x: side < 0 ? goal.x0 : goal.x1, y: ty, kind: 'post', side: side };
  }

  PA.geometry = {
    W: W, H: H, goal: goal, spot: spot,
    zoneRect: zoneRect, zoneCenter: zoneCenter, zoneAt: zoneAt,
    hash01: hash01, flavorFor: flavorFor, targetPoint: targetPoint
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = PA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
