/*!
 * Penalty Arena - scene
 *
 * Draws the stadium on a canvas and animates every kick: the run-up, the boot, the
 * ball, the keeper's dive, the net, the crowd. It does not know the rules: it is told
 * what happened ({ kick, dive, result }) and makes it look good.
 *
 *   var scene = PA.createScene(canvas, { onCue: function (name) {...}, reducedMotion: false });
 *   scene.setMode('pick-kick');               // show the six zones to click
 *   scene.playKick(rec, { kickerSide: 0 })    // -> Promise, resolves when the animation is over
 *
 * Everything is drawn procedurally: there are no image files.
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  var PA = root.PA || (root.PA = {});
  var G = PA.geometry;
  var W = G.W, H = G.H, goal = G.goal, spot = G.spot;

  // ---- small helpers
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOutCubic(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function easeOutBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

  // ---- layout of the picture (see geometry.js for the goal itself)
  var HORIZON = 215;                 // eye level
  var BACK = 0.86;                   // the back of the goal is this much smaller
  var VP = { x: 480, y: HORIZON };
  var back = {
    x0: VP.x + (goal.x0 - VP.x) * BACK, x1: VP.x + (goal.x1 - VP.x) * BACK,
    top: VP.y + (goal.top - VP.y) * BACK, bottom: VP.y + (goal.bottom - VP.y) * BACK
  };
  var STANDS_BOTTOM = 232;
  var BOARD_TOP = 232, BOARD_BOTTOM = 262;
  var PITCH_TOP = 262;

  // ---- timeline of one kick (seconds, before slow motion)
  var T_RUNUP = 0.75;       // keeper shuffles, crowd holds its breath
  var T_FLIGHT = 0.52;      // ball in the air
  var T_AFTER = 1.5;        // reaction after the ball arrives
  var T_REACT = 0.07;       // keeper reaction delay after the strike
  var T_DIVE = 0.46;        // keeper dive duration
var R0 = 16, R1 = 8.5;      // ball radius at the spot and at the goal line
var BOOT_CONTACT = 0.45;  // moment of the swing (0..1) at which the boot meets the ball

  // ---- keeper poses ------------------------------------------------------------
  // hip position, torso tilt (clockwise, rad), arm angles from the torso's "up"
  // direction (0 = straight up, 1.57 = sideways, 3.14 = down), leg angles from "down".
  var IDLE = { x: 480, y: 276, tilt: 0, armR: 2.55, armL: -2.55, legR: 0.2, legL: -0.2 };
  var TORSO = 40, ARM = 36;
  var REACH = TORSO + ARM;

  function divePose(zone) {
    var c = G.zoneCenter(zone), col = zone % 3, row = Math.floor(zone / 3);
    var sgn = col === 0 ? -1 : (col === 2 ? 1 : 0);
    if (sgn === 0) {
      if (row === 0) return { x: c.x, y: 262, tilt: 0, armR: 0.16, armL: -0.16, legR: 0.28, legL: -0.28 }; // jump
      return { x: c.x, y: 292, tilt: 0, armR: 2.3, armL: -2.3, legR: 0.6, legL: -0.6 };               // crouch
    }
    var theta = (row === 0 ? 0.95 : 1.27) * sgn;
    return {
      x: c.x - REACH * Math.sin(theta), y: c.y + REACH * Math.cos(theta),
      tilt: theta, armR: 0.12, armL: -0.12, legR: sgn * 0.3 + 0.1, legL: sgn * 0.3 - 0.1
    };
  }
  function poseMix(a, b, t) {
    var o = {};
    for (var k in a) o[k] = lerp(a[k], b[k], t);
    return o;
  }
  // where the gloves are for a pose (average of both hands)
  function glovePoint(p) {
    var sx = p.x + TORSO * Math.sin(p.tilt), sy = p.y - TORSO * Math.cos(p.tilt);
    var ar = p.tilt + p.armR, al = p.tilt + p.armL;
    return {
      x: sx + ARM * (Math.sin(ar) + Math.sin(al)) / 2,
      y: sy - ARM * (Math.cos(ar) + Math.cos(al)) / 2
    };
  }

  // ---- the scene -----------------------------------------------------------------
  PA.createScene = function (canvas, options) {
    options = options || {};
    var c2 = canvas.getContext('2d');
    var reduced = !!options.reducedMotion;
    var cue = options.onCue || function () {};
    var dpr = 1, scale = 1;
    var T = 0;                                 // global clock (s)
    var last = 0, raf = 0, running = true, destroyed = false;
    var bgCache = null, crowdRows = [], boardStrip = null;

    var kits = {
      a: { shirt: '#e63946', shorts: '#ffffff', sock: '#e63946' },
      b: { shirt: '#3a86ff', shorts: '#ffffff', sock: '#3a86ff' }
    };
    var keeperKits = [
      { shirt: '#ffd23f', shorts: '#222831', sock: '#ffd23f', glove: '#ffffff' },
      { shirt: '#ff8a3d', shorts: '#222831', sock: '#ff8a3d', glove: '#ffffff' }
    ];

    var state = {
      mode: 'idle',            // 'idle' | 'pick-kick' | 'pick-dive'
      hover: -1, focus: -1,
      showKeys: options.showKeys !== false,
      mood: 0, moodTarget: 0,  // crowd excitement 0..1
      keeperPose: IDLE, keeperFrom: IDLE, keeperTween: 1,
      kickerSide: 0, keeperSide: 1,
      shake: 0, flash: 0, zoom: 1,
      postShake: 0,
      net: null,               // { x, y, t0, amp }
      banner: null,
      particles: [],
      sparks: [],
      anim: null,
      ballIdle: true
    };
    var flashes = [];

    // ---------------------------------------------------------------- sizing
    function resize() {
      var rect = canvas.getBoundingClientRect();
      var cssW = Math.max(240, rect.width || canvas.clientWidth || 960);
      dpr = Math.min(2.5, root.devicePixelRatio || 1);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssW * dpr * H / W);
      canvas.style.height = Math.round(cssW * H / W) + 'px';
      scale = canvas.width / W;
      bgCache = null; crowdRows = []; boardStrip = null;
    }

    // ---------------------------------------------------------------- static layers
    function makeLayer(w, h) {
      var cv = root.document.createElement('canvas');
      cv.width = Math.ceil(w * scale); cv.height = Math.ceil(h * scale);
      var cx = cv.getContext('2d');
      cx.setTransform(scale, 0, 0, scale, 0, 0);
      return { cv: cv, cx: cx, w: w, h: h };
    }

    function buildBackground() {
      var L = makeLayer(W, H), x = L.cx, i;
      // sky and stands
      var sky = x.createLinearGradient(0, 0, 0, STANDS_BOTTOM);
      sky.addColorStop(0, '#05081a'); sky.addColorStop(0.55, '#101a45'); sky.addColorStop(1, '#202a63');
      x.fillStyle = sky; x.fillRect(0, 0, W, STANDS_BOTTOM + 2);
      // concrete tiers behind the crowd
      for (i = 0; i < 7; i++) {
        var ty = 36 + i * 26;
        x.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.12)';
        x.fillRect(0, ty, W, 26);
        x.fillStyle = 'rgba(255,255,255,0.07)';
        x.fillRect(0, ty + 25, W, 1);
      }
      // roof shadow
      var roof = x.createLinearGradient(0, 0, 0, 62);
      roof.addColorStop(0, 'rgba(0,0,0,0.85)'); roof.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = roof; x.fillRect(0, 0, W, 62);

      // grass
      var grass = x.createLinearGradient(0, PITCH_TOP, 0, H);
      grass.addColorStop(0, '#15612f'); grass.addColorStop(0.5, '#1c7a3a'); grass.addColorStop(1, '#23903f');
      x.fillStyle = grass; x.fillRect(0, PITCH_TOP, W, H - PITCH_TOP);
      // mowing stripes: bands grow towards the camera
      var N = 15;
      for (i = 0; i < N; i++) {
        if (i % 2) continue;
        var y0 = PITCH_TOP + (H - PITCH_TOP) * Math.pow(i / N, 1.7);
        var y1 = PITCH_TOP + (H - PITCH_TOP) * Math.pow((i + 1) / N, 1.7);
        x.fillStyle = 'rgba(0,0,0,0.10)';
        x.fillRect(0, y0, W, y1 - y0);
      }
      // light falloff on the pitch
      var lightL = x.createRadialGradient(480, 330, 40, 480, 330, 560);
      lightL.addColorStop(0, 'rgba(255,255,220,0.13)'); lightL.addColorStop(1, 'rgba(255,255,220,0)');
      x.fillStyle = lightL; x.fillRect(0, PITCH_TOP, W, H - PITCH_TOP);

      // pitch markings (white, a little transparent so they sit in the grass)
      x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineWidth = 3; x.lineCap = 'round';
      // goal line
      x.beginPath(); x.moveTo(0, goal.bottom); x.lineTo(W, goal.bottom); x.stroke();
      // six-yard box
      x.lineWidth = 2.6;
      x.beginPath();
      x.moveTo(goal.x0 - 56, goal.bottom); x.lineTo(goal.x0 - 82, 376); x.lineTo(goal.x1 + 82, 376); x.lineTo(goal.x1 + 56, goal.bottom);
      x.stroke();
      // penalty area (mostly out of view)
      x.beginPath();
      x.moveTo(goal.x0 - 190, goal.bottom); x.lineTo(goal.x0 - 330, H + 40);
      x.moveTo(goal.x1 + 190, goal.bottom); x.lineTo(goal.x1 + 330, H + 40);
      x.stroke();
      // penalty spot
      x.fillStyle = 'rgba(255,255,255,0.95)';
      x.beginPath(); x.ellipse(spot.x, spot.y + 12, 9, 3.4, 0, 0, Math.PI * 2); x.fill();

      // advertising boards (frame only, the text is animated)
      var bd = x.createLinearGradient(0, BOARD_TOP, 0, BOARD_BOTTOM);
      bd.addColorStop(0, '#0b1230'); bd.addColorStop(1, '#17214f');
      x.fillStyle = bd; x.fillRect(0, BOARD_TOP, W, BOARD_BOTTOM - BOARD_TOP);
      x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(0, BOARD_TOP, W, 2);
      x.fillStyle = 'rgba(0,0,0,0.5)'; x.fillRect(0, BOARD_BOTTOM - 2, W, 2);

      // floodlight towers
      [70, 890].forEach(function (lx) {
        x.fillStyle = '#0c1128'; x.fillRect(lx - 3, 20, 6, STANDS_BOTTOM - 20);
        x.fillStyle = '#1a2250'; x.fillRect(lx - 26, 10, 52, 22);
        for (var r = 0; r < 2; r++) for (var cc = 0; cc < 5; cc++) {
          x.fillStyle = '#fffbe0';
          x.beginPath(); x.arc(lx - 20 + cc * 10, 17 + r * 10, 3.4, 0, Math.PI * 2); x.fill();
        }
      });
      return L;
    }

    function buildCrowd() {
      var rng = PA.makeRng('crowd-v1');
      var teamA = ['#e63946', '#ff6b6b', '#ffffff', '#c1121f', '#f1faee'];
      var teamB = ['#3a86ff', '#74c0fc', '#ffffff', '#1c5bd9', '#e7f5ff'];
      var mixed = ['#ffd23f', '#06d6a0', '#9b5de5', '#f8f9fa', '#ff8a3d', '#adb5bd'];
      crowdRows = [];
      for (var r = 0; r < 7; r++) {
        var L = makeLayer(W + 40, 34), x = L.cx;
        var base = 28, size = 0.72 + r * 0.075, step = 15 * size + 1;
        for (var px = 6; px < W + 34; px += step) {
          var jitter = (rng.next() - 0.5) * 4;
          var f = px / W;
          var pal = f < 0.34 ? teamA : (f > 0.66 ? teamB : mixed);
          if (rng.chance(0.18)) pal = mixed;
          var col = rng.pick(pal);
          var hy = base - 15 * size + (rng.next() - 0.5) * 2;
          // body
          x.fillStyle = col;
          x.beginPath();
          x.moveTo(px + jitter - 6.4 * size, base + 4);
          x.quadraticCurveTo(px + jitter - 6.4 * size, base - 10 * size, px + jitter, base - 10 * size);
          x.quadraticCurveTo(px + jitter + 6.4 * size, base - 10 * size, px + jitter + 6.4 * size, base + 4);
          x.closePath(); x.fill();
          // head
          x.fillStyle = rng.pick(['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac']);
          x.beginPath(); x.arc(px + jitter, hy, 4.4 * size, 0, Math.PI * 2); x.fill();
          // hair
          if (rng.chance(0.7)) {
            x.fillStyle = rng.pick(['#1b1b1b', '#3b2a20', '#6b4423', '#caa26a']);
            x.beginPath(); x.arc(px + jitter, hy - 1.2 * size, 4.5 * size, Math.PI, 0); x.fill();
          }
          // raised arm / flag now and then
          if (rng.chance(0.14)) {
            x.strokeStyle = col; x.lineWidth = 2.2 * size; x.lineCap = 'round';
            x.beginPath(); x.moveTo(px + jitter + 5 * size, base - 6 * size); x.lineTo(px + jitter + 9 * size, hy - 9 * size); x.stroke();
          }
        }
        // darken the farther rows
        x.globalCompositeOperation = 'source-atop';
        x.fillStyle = 'rgba(8,12,40,' + (0.5 - r * 0.07) + ')';
        x.fillRect(0, 0, L.w, L.h);
        x.globalCompositeOperation = 'source-over';
        crowdRows.push(L);
      }
    }

    function buildBoards() {
      var text = '   PENALTY ARENA  \u2605  WRITE A BOT  \u2605  BEAT THE KEEPER  \u2605  OPEN SOURCE  \u2605  MIT  \u2605  NASH WAS HERE   ';
      var L = makeLayer(W * 2, 30), x = L.cx;
      x.font = '800 15px system-ui, "Segoe UI", Arial, sans-serif';
      x.textBaseline = 'middle';
      var tw = Math.max(1, x.measureText(text).width), px = 0, k = 0;
      var colors = ['#ffd23f', '#7bffb2', '#74c0fc', '#ff9aa2'];
      while (px < W * 2 + tw) {
        x.fillStyle = colors[k++ % colors.length];
        x.fillText(text, px, 15);
        px += tw;
      }
      boardStrip = { layer: L, width: tw };
    }

    function ensureLayers() {
      if (!bgCache) bgCache = buildBackground();
      if (!crowdRows.length) buildCrowd();
      if (!boardStrip) buildBoards();
    }

    // ---------------------------------------------------------------- drawing
    function drawCrowd() {
      var amp = reduced ? 0.4 : (1 + state.mood * 6);
      var speed = 3.2 + state.mood * 4;
      for (var r = 0; r < crowdRows.length; r++) {
        var L = crowdRows[r];
        var off = Math.sin(T * speed + r * 0.9) * amp * (0.35 + r * 0.12);
        if (state.mood > 0.55 && !reduced) off -= Math.abs(Math.sin(T * speed * 0.8 + r)) * state.mood * 3;
        c2.drawImage(L.cv, -20, 36 + r * 26 - 24 + off, L.w, L.h);
      }
      // camera flashes
      if (!reduced) {
        if (Math.random() < 0.06 + state.mood * 0.25) {
          flashes.push({ x: Math.random() * W, y: 40 + Math.random() * 170, t: 0 });
        }
        for (var i = flashes.length - 1; i >= 0; i--) {
          var f = flashes[i]; f.t += 0.05;
          if (f.t > 1) { flashes.splice(i, 1); continue; }
          var a = (1 - f.t);
          c2.fillStyle = 'rgba(255,255,255,' + (0.9 * a) + ')';
          c2.beginPath(); c2.arc(f.x, f.y, 1.5 + 3 * a, 0, Math.PI * 2); c2.fill();
          c2.strokeStyle = 'rgba(255,255,255,' + (0.5 * a) + ')'; c2.lineWidth = 1;
          c2.beginPath(); c2.moveTo(f.x - 7 * a, f.y); c2.lineTo(f.x + 7 * a, f.y); c2.moveTo(f.x, f.y - 7 * a); c2.lineTo(f.x, f.y + 7 * a); c2.stroke();
        }
      }
    }

    function drawBoards() {
      var off = reduced ? 0 : (T * 48) % boardStrip.width;
      c2.save();
      c2.beginPath(); c2.rect(0, BOARD_TOP + 2, W, BOARD_BOTTOM - BOARD_TOP - 4); c2.clip();
      c2.drawImage(boardStrip.layer.cv, -off, BOARD_TOP + 1, boardStrip.layer.w, boardStrip.layer.h);
      c2.restore();
    }

    function drawFloodlightGlow() {
      [70, 890].forEach(function (lx) {
        var g = c2.createRadialGradient(lx, 22, 4, lx, 22, 150);
        g.addColorStop(0, 'rgba(255,250,210,0.55)'); g.addColorStop(1, 'rgba(255,250,210,0)');
        c2.fillStyle = g; c2.fillRect(lx - 150, 0, 300, 220);
      });
    }

    function drawGoalBack() {
      var x0 = goal.x0, x1 = goal.x1, t = goal.top, b = goal.bottom;
      // frame behind
      c2.strokeStyle = 'rgba(190,200,230,0.55)'; c2.lineWidth = 2;
      c2.beginPath();
      c2.moveTo(x0, t); c2.lineTo(back.x0, back.top); c2.lineTo(back.x0, back.bottom); c2.lineTo(x0, b);
      c2.moveTo(x1, t); c2.lineTo(back.x1, back.top); c2.lineTo(back.x1, back.bottom); c2.lineTo(x1, b);
      c2.moveTo(back.x0, back.top); c2.lineTo(back.x1, back.top);
      c2.stroke();
      // shade inside the goal
      c2.fillStyle = 'rgba(4,8,26,0.5)';
      c2.beginPath(); c2.moveTo(x0, t); c2.lineTo(x1, t); c2.lineTo(back.x1, back.top); c2.lineTo(back.x1, back.bottom); c2.lineTo(x1, b); c2.lineTo(x0, b); c2.lineTo(back.x0, back.bottom); c2.lineTo(back.x0, back.top); c2.closePath();
      c2.fill();

      // net
      var nx = 24, ny = 8, i, j;
      c2.strokeStyle = 'rgba(255,255,255,0.30)'; c2.lineWidth = 1;
      var net = state.net, tau = net ? T - net.t0 : 0;
      var live = net && tau < 2.2;
      function disp(px, py) {
        if (!live) return [px, py];
        var dx = px - net.x, dy = py - net.y, r = Math.sqrt(dx * dx + dy * dy) + 0.001;
        var env = Math.exp(-r / 95) * Math.exp(-tau * 2.3) * net.amp;
        var wave = Math.sin(r / 13 - tau * 19) * env;
        var ox = px + (dx / r) * wave * 0.6, oy = py + (dy / r) * wave * 0.6 + env * 4 * Math.cos(tau * 14);
        return [clamp(ox, back.x0 - 3, back.x1 + 3), clamp(oy, back.top - 3, back.bottom + 1)];
      }
      c2.beginPath();
      for (i = 0; i <= nx; i++) {
        var bx = lerp(back.x0, back.x1, i / nx);
        var p0 = disp(bx, back.top), p1 = disp(bx, back.bottom);
        c2.moveTo(p0[0], p0[1]); c2.lineTo(p1[0], p1[1]);
      }
      for (j = 0; j <= ny; j++) {
        var by = lerp(back.top, back.bottom, j / ny);
        for (i = 0; i <= nx; i++) {
          var q = disp(lerp(back.x0, back.x1, i / nx), by);
          if (i === 0) c2.moveTo(q[0], q[1]); else c2.lineTo(q[0], q[1]);
        }
      }
      // roof and side nets
      for (i = 0; i <= nx; i += 2) {
        var fx = lerp(x0, x1, i / nx), kx = lerp(back.x0, back.x1, i / nx);
        c2.moveTo(fx, t); c2.lineTo(kx, back.top);
      }
      for (j = 0; j <= ny; j += 2) {
        var fy = lerp(t, b, j / ny), ky = lerp(back.top, back.bottom, j / ny);
        c2.moveTo(x0, fy); c2.lineTo(back.x0, ky);
        c2.moveTo(x1, fy); c2.lineTo(back.x1, ky);
      }
      c2.stroke();
    }

    function drawGoalFront() {
      var x0 = goal.x0, x1 = goal.x1, t = goal.top, b = goal.bottom;
      var shake = state.postShake > 0 ? Math.sin(T * 90) * 2.2 * state.postShake : 0;
      c2.save();
      c2.translate(shake, 0);
      c2.lineCap = 'round';
      // soft shadow on the grass
      c2.fillStyle = 'rgba(0,0,0,0.28)';
      c2.beginPath(); c2.ellipse(480, b + 5, (x1 - x0) / 2 + 20, 7, 0, 0, Math.PI * 2); c2.fill();
      // posts and bar
      function bar(ax, ay, bx, by, w) {
        c2.strokeStyle = '#8f9bb8'; c2.lineWidth = w + 2.5;
        c2.beginPath(); c2.moveTo(ax, ay); c2.lineTo(bx, by); c2.stroke();
        c2.strokeStyle = '#ffffff'; c2.lineWidth = w;
        c2.beginPath(); c2.moveTo(ax, ay); c2.lineTo(bx, by); c2.stroke();
        c2.strokeStyle = 'rgba(160,175,210,0.65)'; c2.lineWidth = Math.max(1.5, w * 0.3);
        c2.beginPath(); c2.moveTo(ax + w * 0.18, ay + w * 0.18); c2.lineTo(bx + w * 0.18, by + w * 0.18); c2.stroke();
      }
      bar(x0, b, x0, t, 8); bar(x1, b, x1, t, 8); bar(x0 - 4, t, x1 + 4, t, 8);
      c2.restore();
    }

    // simple articulated goalkeeper
    function limb(ax, ay, bx, by, w, color) {
      c2.strokeStyle = color; c2.lineWidth = w; c2.lineCap = 'round';
      c2.beginPath(); c2.moveTo(ax, ay); c2.lineTo(bx, by); c2.stroke();
    }
    function drawKeeper(p, kit, alpha) {
      c2.save();
      if (alpha != null) c2.globalAlpha = alpha;
      // ground shadow
      c2.fillStyle = 'rgba(0,0,0,0.30)';
      c2.beginPath(); c2.ellipse(p.x, goal.bottom + 4, 34 + Math.abs(Math.sin(p.tilt)) * 28, 6, 0, 0, Math.PI * 2); c2.fill();
      c2.translate(p.x, p.y);
      c2.rotate(p.tilt);
      var skin = '#e0ac69';
      // legs (angle from "down")
      [[p.legL, -7], [p.legR, 7]].forEach(function (l) {
        var a = l[0], hx = l[1];
        var kx = hx + Math.sin(a) * 19, ky = Math.cos(a) * 19;
        var fx = hx + Math.sin(a * 1.25) * 40, fy = Math.cos(a * 1.25) * 40;
        limb(hx, 0, kx, ky, 11, kit.shorts);
        limb(kx, ky, fx, fy, 9, kit.sock);
        c2.fillStyle = '#15161c';
        c2.beginPath(); c2.ellipse(fx + Math.sin(a) * 2, fy + 3, 8, 4.5, a, 0, Math.PI * 2); c2.fill();
      });
      // torso
      c2.fillStyle = kit.shirt;
      c2.beginPath();
      c2.moveTo(-14, 2); c2.lineTo(-13, -TORSO + 6); c2.quadraticCurveTo(0, -TORSO - 3, 13, -TORSO + 6); c2.lineTo(14, 2); c2.closePath();
      c2.fill();
      c2.fillStyle = kit.shorts; c2.fillRect(-14, -4, 28, 10);
      c2.fillStyle = 'rgba(255,255,255,0.25)'; c2.fillRect(-14, -22, 28, 4);
      // head
      c2.fillStyle = skin; c2.beginPath(); c2.arc(0, -TORSO - 12, 10, 0, Math.PI * 2); c2.fill();
      c2.fillStyle = '#2a1d14'; c2.beginPath(); c2.arc(0, -TORSO - 15, 10.4, Math.PI * 1.02, Math.PI * 1.98); c2.fill();
      // arms
      [[p.armL, -12], [p.armR, 12]].forEach(function (a) {
        var ang = a[0], sx = a[1], sy = -TORSO + 6;
        var ex = sx + Math.sin(ang) * ARM * 0.5, ey = sy - Math.cos(ang) * ARM * 0.5;
        var gx = sx + Math.sin(ang * 1.04) * ARM, gy = sy - Math.cos(ang * 1.04) * ARM;
        limb(sx, sy, ex, ey, 9.5, kit.shirt);
        limb(ex, ey, gx, gy, 8, skin);
        c2.fillStyle = kit.glove;
        c2.beginPath(); c2.arc(gx, gy, 7, 0, Math.PI * 2); c2.fill();
        c2.strokeStyle = 'rgba(0,0,0,0.35)'; c2.lineWidth = 1.2; c2.stroke();
      });
      c2.restore();
    }

    function drawBall(b) {
      var r = b.r;
      // shadow on the ground
      if (b.shadow) {
        var sh = clamp(1 - b.h / 160, 0.15, 1);
        c2.fillStyle = 'rgba(0,0,0,' + (0.32 * sh) + ')';
        c2.beginPath(); c2.ellipse(b.gx, b.gy + r * 0.8, r * 1.1 * (0.7 + sh * 0.4), r * 0.38, 0, 0, Math.PI * 2); c2.fill();
      }
      c2.save();
      c2.translate(b.x, b.y);
      var g = c2.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.05);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#e9edf7'); g.addColorStop(1, '#b6bfd6');
      c2.fillStyle = g;
      c2.beginPath(); c2.arc(0, 0, r, 0, Math.PI * 2); c2.fill();
      // panels
      c2.rotate(b.spin || 0);
      c2.fillStyle = '#1d2233';
      pentagon(0, 0, r * 0.36);
      for (var i = 0; i < 5; i++) {
        var a = i * Math.PI * 2 / 5;
        c2.save(); c2.translate(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82); c2.rotate(a + Math.PI / 2);
        pentagon(0, 0, r * 0.22); c2.restore();
      }
      c2.restore();
      c2.strokeStyle = 'rgba(20,28,60,0.45)'; c2.lineWidth = Math.max(1, r * 0.08);
      c2.beginPath(); c2.arc(b.x, b.y, r, 0, Math.PI * 2); c2.stroke();
    }
    function pentagon(cx, cy, r) {
      c2.beginPath();
      for (var i = 0; i < 5; i++) {
        var a = -Math.PI / 2 + i * Math.PI * 2 / 5;
        var px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
        if (i === 0) c2.moveTo(px, py); else c2.lineTo(px, py);
      }
      c2.closePath(); c2.fill();
    }

    // First-person boot swinging in to hit the ball: you see your own leg from behind.
    // phase 0..1; the toe meets the ball at BOOT_CONTACT.
    function drawBoot(phase, kit) {
      if (phase <= 0 || phase >= 1) return;
      var ox, oy, ang, sc = 1.12, alpha = 1;
      if (phase < BOOT_CONTACT) {
        var p = phase / BOOT_CONTACT; p = p * p;            // speeds up into the ball
        ox = lerp(280, 463, p); oy = lerp(700, 521, p); ang = lerp(0.55, 0.12, p);
      } else {
        var q = (phase - BOOT_CONTACT) / (1 - BOOT_CONTACT), e = easeOutCubic(q);
        ox = lerp(463, 580, e); oy = lerp(521, 330, e); ang = lerp(0.12, 0.6, e); sc = lerp(1.12, 0.9, e);
        alpha = clamp(1 - (q - 0.2) / 0.5, 0, 1);
      }
      c2.save();
      c2.globalAlpha = alpha;
      c2.translate(ox, oy); c2.rotate(ang); c2.scale(sc, sc);
      // shin and sock go down and out of the picture, towards your body
      var sock = c2.createLinearGradient(-18, 0, 22, 0);
      sock.addColorStop(0, kit.sock); sock.addColorStop(0.5, kit.sock); sock.addColorStop(1, 'rgba(0,0,0,0.35)');
      c2.fillStyle = kit.sock;
      c2.beginPath(); c2.moveTo(-18, 26); c2.lineTo(-22, 330); c2.lineTo(26, 330); c2.lineTo(22, 26); c2.closePath(); c2.fill();
      c2.fillStyle = 'rgba(0,0,0,0.20)'; c2.fillRect(8, 26, 14, 304);
      c2.fillStyle = 'rgba(255,255,255,0.75)'; c2.fillRect(-20, 80, 44, 9);
      // the boot, seen from above and behind: toe points at the goal
      var bg = c2.createLinearGradient(0, -64, 0, 36);
      bg.addColorStop(0, '#343a58'); bg.addColorStop(1, '#12141f');
      c2.fillStyle = bg;
      c2.beginPath();
      c2.moveTo(-20, 34); c2.lineTo(-23, 2); c2.quadraticCurveTo(-28, -40, -8, -58);
      c2.quadraticCurveTo(10, -68, 23, -44); c2.quadraticCurveTo(30, -18, 23, 34); c2.closePath(); c2.fill();
      c2.strokeStyle = '#ffd23f'; c2.lineWidth = 4; c2.lineCap = 'round';
      c2.beginPath(); c2.moveTo(-14, -6); c2.quadraticCurveTo(0, -22, 16, -6); c2.stroke();
      c2.strokeStyle = 'rgba(255,255,255,0.55)'; c2.lineWidth = 2;
      for (var i = 0; i < 4; i++) { c2.beginPath(); c2.moveTo(-9, 14 - i * 9); c2.lineTo(11, 14 - i * 9); c2.stroke(); }
      c2.restore();
    }

    function drawZoneGrid() {
      if (state.mode === 'idle') return;
      var kick = state.mode === 'pick-kick';
      var accent = kick ? '255,210,63' : '116,192,252';
      for (var z = 0; z < 6; z++) {
        var r = G.zoneRect(z);
        var on = z === state.hover || z === state.focus;
        c2.fillStyle = on ? 'rgba(' + accent + ',0.30)' : 'rgba(255,255,255,0.05)';
        c2.fillRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
        c2.setLineDash(on ? [] : [7, 6]);
        c2.strokeStyle = on ? 'rgb(' + accent + ')' : 'rgba(255,255,255,0.42)';
        c2.lineWidth = on ? 3 : 1.5;
        c2.strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
        c2.setLineDash([]);
        if (state.showKeys) {
          var key = 'QWEASD'[z];
          c2.font = '700 15px ui-monospace, Menlo, Consolas, monospace';
          c2.fillStyle = on ? '#fff' : 'rgba(255,255,255,0.7)';
          c2.textAlign = 'left'; c2.textBaseline = 'top';
          c2.fillText(key, r.x + 11, r.y + 9);
        }
      }
      var hz = state.hover >= 0 ? state.hover : state.focus;
      if (hz >= 0) {
        var cc = G.zoneCenter(hz);
        if (kick) {
          // crosshair
          c2.strokeStyle = 'rgba(255,210,63,0.95)'; c2.lineWidth = 2;
          c2.beginPath(); c2.arc(cc.x, cc.y, 15, 0, Math.PI * 2);
          c2.moveTo(cc.x - 24, cc.y); c2.lineTo(cc.x - 8, cc.y); c2.moveTo(cc.x + 8, cc.y); c2.lineTo(cc.x + 24, cc.y);
          c2.moveTo(cc.x, cc.y - 24); c2.lineTo(cc.x, cc.y - 8); c2.moveTo(cc.x, cc.y + 8); c2.lineTo(cc.x, cc.y + 24);
          c2.stroke();
        } else {
          // ghost of the keeper in the dive pose
          drawKeeper(divePose(hz), keeperKits[state.keeperSide === 1 ? 1 : 0], 0.32);
        }
      }
    }

    function drawParticles() {
      var i, p;
      for (i = state.particles.length - 1; i >= 0; i--) {
        p = state.particles[i];
        c2.save();
        c2.globalAlpha = clamp(p.life / 0.6, 0, 1);
        c2.translate(p.x, p.y); c2.rotate(p.rot);
        c2.fillStyle = p.color;
        c2.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        c2.restore();
      }
      for (i = state.sparks.length - 1; i >= 0; i--) {
        p = state.sparks[i];
        c2.fillStyle = 'rgba(' + p.rgb + ',' + clamp(p.life / 0.4, 0, 1) + ')';
        c2.beginPath(); c2.arc(p.x, p.y, p.r, 0, Math.PI * 2); c2.fill();
      }
    }

    function drawBanner() {
      var b = state.banner;
      if (!b) return;
      var age = T - b.t0;
      if (age > b.dur) { state.banner = null; return; }
      var pop = age < 0.28 ? easeOutBack(age / 0.28) : 1;
      var fade = age > b.dur - 0.35 ? clamp((b.dur - age) / 0.35, 0, 1) : 1;
      c2.save();
      c2.globalAlpha = fade;
      c2.translate(480, b.y || 118);
      c2.scale(pop, pop);
      c2.rotate(b.tilt || 0);
      c2.font = '900 ' + (b.size || 78) + 'px system-ui, "Segoe UI", Arial, sans-serif';
      c2.textAlign = 'center'; c2.textBaseline = 'middle';
      c2.lineJoin = 'round';
      c2.lineWidth = 12; c2.strokeStyle = 'rgba(8,12,36,0.9)';
      c2.strokeText(b.text, 0, 0);
      c2.lineWidth = 5; c2.strokeStyle = b.edge || '#ffffff';
      c2.strokeText(b.text, 0, 0);
      c2.fillStyle = b.color;
      c2.fillText(b.text, 0, 0);
      c2.restore();
    }

    function drawVignette() {
      var g = c2.createRadialGradient(480, 270, 250, 480, 270, 620);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
      c2.fillStyle = g; c2.fillRect(0, 0, W, H);
      if (state.flash > 0.01) {
        c2.fillStyle = 'rgba(255,255,255,' + (state.flash * 0.35) + ')';
        c2.fillRect(0, 0, W, H);
      }
    }

    // ---------------------------------------------------------------- kick animation
    // Computes everything for time `tk` into the kick. Pure with respect to `anim`.
    function kickFrame(a, tk) {
      var rec = a.rec;
      var strikeT = a.tRun;
      var fl = a.flight;
      var out = { ball: null, bootPhase: 0, keeper: null, behind: false };
      // boot: swing begins before the strike so that contact happens at strikeT
      var swingLen = 0.28 / BOOT_CONTACT, swingStart = strikeT - 0.28;
      out.bootPhase = (tk - swingStart) / swingLen;
      // keeper
      var kp;
      var ktarget = a.keeperTarget;
      // before the strike the keeper shuffles on his line, nervously
      function sway(t) {
        return {
          x: IDLE.x + Math.sin(t * 7.5) * 20, y: IDLE.y - Math.abs(Math.sin(t * 7.5)) * 3, tilt: Math.sin(t * 7.5) * 0.06,
          armR: IDLE.armR - 0.35 + Math.sin(t * 11) * 0.2, armL: IDLE.armL + 0.35 - Math.sin(t * 11) * 0.2, legR: 0.26, legL: -0.26
        };
      }
      var diveStart = strikeT + T_REACT;
      if (tk < diveStart) {
        kp = poseMix(a.keeperFrom, sway(tk), easeOutCubic(clamp(tk / 0.45, 0, 1)));
      } else {
        var dv = clamp((tk - diveStart) / T_DIVE, 0, 1);
        kp = poseMix(sway(diveStart), ktarget, easeOutCubic(dv));
        kp.y -= Math.sin(Math.PI * dv) * (ktarget.tilt !== 0 ? 22 : 4);
      }
      out.keeper = kp;

      // ball
      var u = (tk - strikeT) / fl;
      var tp = a.target;
      if (u < 0) {
        out.ball = { x: spot.x, y: spot.y, r: R0, spin: 0, shadow: true, gx: spot.x, gy: spot.y, h: 0 };
        return out;
      }
      var kind = a.kind;
      var Hend = goal.bottom - tp.y;
      function fly(uu) {
        var gx = lerp(spot.x, tp.x, uu), gy = lerp(spot.y, goal.bottom, uu);
        var bump = (rec.kick < 3 ? 26 : 8) * Math.sin(Math.PI * clamp(uu, 0, 1));
        var h = Hend * uu + bump;
        return { x: gx, y: gy - h, r: lerp(R0, R1, clamp(uu, 0, 1.4)), gx: gx, gy: gy, h: h, spin: uu * 22, shadow: true };
      }
      if (u <= 1) {
        out.ball = fly(u);
        return out;
      }
      var tau = (tk - strikeT - fl);        // seconds since arrival
      var end = fly(1);
      if (kind === 'net') {
        // into the net: slows, bulges backwards, drops
        var k = clamp(tau / 0.55, 0, 1);
        var sx = lerp(end.x, lerp(VP.x, end.x, 0.9), easeOutCubic(k));
        var sy = lerp(end.y, lerp(VP.y, end.y, 0.93), easeOutCubic(k)) + 70 * k * k;
        sy = Math.min(sy, back.bottom - 7);
        out.ball = { x: sx, y: sy, r: lerp(R1, R1 - 1.2, k), spin: 22 + tau * 6, shadow: false, gx: sx, gy: sy, h: 0 };
        out.behind = true;
        return out;
      }
      if (kind === 'catch') {
        var gp = glovePoint(kp);
        var kk = clamp(tau / 0.18, 0, 1);
        out.ball = { x: lerp(end.x, gp.x, kk), y: lerp(end.y, gp.y, kk), r: R1, spin: 22, shadow: false, gx: end.x, gy: end.y, h: 0 };
        return out;
      }
      if (kind === 'parry' || kind === 'punch') {
        var sgn = a.deflect;
        var vx = kind === 'parry' ? sgn * 230 : sgn * 90, vy = kind === 'parry' ? -150 : -330;
        var gravity = 640;
        var bx = end.x + vx * tau, by = end.y + vy * tau + 0.5 * gravity * tau * tau;
        var grow = kind === 'punch' ? 1 + tau * 0.8 : 1;
        if (by > goal.bottom + 20) { by = goal.bottom + 20 - Math.abs(by - goal.bottom - 20) * 0.35; }
        out.ball = { x: bx, y: by, r: R1 * grow, spin: 22 + tau * 14 * sgn, shadow: false, gx: bx, gy: goal.bottom, h: 0 };
        return out;
      }
      if (kind === 'post' || kind === 'bar') {
        var s = tp.side || 1;
        var pvx = kind === 'post' ? -s * 120 : s * 60, pvy = kind === 'post' ? 90 : -170;
        var bx2 = end.x + pvx * tau, by2 = end.y + pvy * tau + 0.5 * 560 * tau * tau;
        var grow2 = kind === 'post' ? 1 + tau * 1.1 : 1 + tau * 0.2;
        out.ball = { x: bx2, y: Math.min(by2, 500), r: R1 * grow2, spin: 22 + tau * 16, shadow: false, gx: bx2, gy: goal.bottom, h: 0 };
        return out;
      }
      // wide / over: keeps going, getting smaller
      var more = lerp(1, 1.5, clamp(tau / 0.5, 0, 1));
      var ex = fly(more);
      out.ball = { x: ex.x + (kind === 'wide' ? (tp.x < 480 ? -1 : 1) * tau * 160 : 0), y: ex.y - (kind === 'over' ? tau * 120 : 0), r: ex.r, spin: 22 + tau * 12, shadow: false, gx: ex.gx, gy: ex.gy, h: 0 };
      return out;
    }

    function makeAnim(rec, opts) {
      opts = opts || {};
      var slow = opts.slow ? 1.7 : 1;
      var tp = G.targetPoint(rec);
      var flavor = G.flavorFor(rec);
      var keeperZone = rec.result === 'saved' ? rec.kick : rec.dive;
      var tr = reduced ? 0.45 : (opts.quick ? 0.5 : T_RUNUP);
      var a = {
        rec: rec, tk: 0, speed: opts.speed || 1, target: tp, kind: flavor,
        tRun: tr + (opts.slow ? 0.35 : 0),
        flight: T_FLIGHT * slow, slow: !!opts.slow,
        end: 0, keeperFrom: state.keeperPose,
        keeperTarget: divePose(keeperZone),
        deflect: (G.hash01(rec.n || 0, 9, rec.kick) < 0.5 ? -1 : 1),
        cues: {}, resolve: null, resultShown: false,
        kickerSide: opts.kickerSide || 0
      };
      // a parried ball goes towards the side the keeper is diving to
      var kc = divePose(keeperZone);
      a.deflect = kc.tilt < 0 ? -1 : (kc.tilt > 0 ? 1 : a.deflect);
      a.end = a.tRun + a.flight + (reduced ? 0.9 : T_AFTER) * (opts.quick ? 0.7 : 1);
      return a;
    }

    function stepAnim(a, dt) {
      var prev = a.tk;
      a.tk += dt * a.speed;
      var tk = a.tk, rec = a.rec;
      var strike = a.tRun, arrive = a.tRun + a.flight;
      function once(name, cond, fn) { if (cond && !a.cues[name]) { a.cues[name] = true; fn(); } }
      once('whistle', tk >= 0.05, function () { cue('whistle'); });
      once('run', tk >= strike - 0.3, function () { cue('run'); });
      once('strike', tk >= strike, function () { cue('kick'); state.moodTarget = 0.1; });
      once('dive', tk >= strike + T_REACT, function () { cue('dive'); });
      once('arrive', tk >= arrive, function () { onArrive(a); });
      if (a.rec.result === 'goal') once('goalFx', tk >= arrive + 0.04, function () { cue('cheer'); });
      if (tk >= a.end) {
        state.keeperPose = kickFrame(a, a.end).keeper;
        state.anim = null;
        if (a.resolve) a.resolve();
      }
      return tk - prev;
    }

    function onArrive(a) {
      var rec = a.rec, tp = a.target, kind = a.kind;
      if (rec.result === 'goal') {
        state.net = { x: tp.x, y: tp.y, t0: T, amp: 22 };
        state.moodTarget = 1; state.shake = reduced ? 0 : 0.8; state.flash = reduced ? 0 : 0.6;
        cue('net');
        if (!reduced) confetti(70);
      } else if (rec.result === 'saved') {
        state.moodTarget = 0.35; state.shake = reduced ? 0 : 0.3;
        cue('save');
        spark(tp.x, tp.y, '255,255,255', 12);
      } else {
        state.moodTarget = 0.05;
        if (kind === 'post' || kind === 'bar') {
          cue('post'); state.postShake = 1; spark(tp.x, tp.y, '255,240,180', 16); state.shake = reduced ? 0 : 0.5;
        } else {
          cue('miss');
        }
      }
    }

    function confetti(n) {
      var colors = ['#ffd23f', '#e63946', '#3a86ff', '#06d6a0', '#ffffff', '#ff8a3d', '#9b5de5'];
      for (var i = 0; i < n; i++) {
        state.particles.push({
          x: 120 + Math.random() * 720, y: -10 - Math.random() * 80,
          vx: (Math.random() - 0.5) * 90, vy: 90 + Math.random() * 190,
          rot: Math.random() * 6, vr: (Math.random() - 0.5) * 10,
          w: 5 + Math.random() * 6, h: 3 + Math.random() * 4, life: 2.6 + Math.random() * 1.2,
          color: colors[(Math.random() * colors.length) | 0]
        });
      }
    }
    function spark(x, y, rgb, n) {
      if (reduced) return;
      for (var i = 0; i < n; i++) {
        var ang = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 150;
        state.sparks.push({ x: x, y: y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 40, r: 1.5 + Math.random() * 2.2, life: 0.4 + Math.random() * 0.3, rgb: rgb });
      }
    }

    // ---------------------------------------------------------------- main loop
    function update(dt) {
      T += dt;
      state.mood += (state.moodTarget - state.mood) * Math.min(1, dt * 3.2);
      if (!state.anim) state.moodTarget += (0.12 - state.moodTarget) * Math.min(1, dt * 0.6);
      state.shake = Math.max(0, state.shake - dt * 2.2);
      state.flash = Math.max(0, state.flash - dt * 2.6);
      state.postShake = Math.max(0, state.postShake - dt * 2.4);
      var i, p;
      for (i = state.particles.length - 1; i >= 0; i--) {
        p = state.particles[i];
        p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 120 * dt; p.rot += p.vr * dt;
        if (p.life <= 0 || p.y > H + 20) state.particles.splice(i, 1);
      }
      for (i = state.sparks.length - 1; i >= 0; i--) {
        p = state.sparks[i];
        p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 420 * dt;
        if (p.life <= 0) state.sparks.splice(i, 1);
      }
      if (state.anim) stepAnim(state.anim, dt);
    }

    function draw() {
      ensureLayers();
      c2.setTransform(scale, 0, 0, scale, 0, 0);
      c2.clearRect(0, 0, W, H);
      c2.save();
      var zoom = 1, sx = 0, sy = 0;
      if (state.anim) {
        var tkz = state.anim.tk, tr = state.anim.tRun;
        var zin = clamp(tkz / tr, 0, 1);
        zoom = 1 + 0.035 * easeInOutCubic(zin) * (state.anim.slow ? 1.8 : 1);
        if (tkz > tr + state.anim.flight) zoom -= 0.02 * clamp((tkz - tr - state.anim.flight) / 0.6, 0, 1);
      }
      if (state.shake > 0) { sx = (Math.random() - 0.5) * 9 * state.shake; sy = (Math.random() - 0.5) * 7 * state.shake; }
      c2.translate(480 + sx, 300 + sy); c2.scale(zoom, zoom); c2.translate(-480, -300);

      c2.drawImage(bgCache.cv, 0, 0, W, H);
      drawCrowd();
      drawBoards();
      drawFloodlightGlow();
      drawGoalBack();

      var a = state.anim, frame = null;
      var kit = keeperKits[state.keeperSide === 1 ? 1 : 0];
      if (a) frame = kickFrame(a, a.tk);
      if (frame && frame.behind) drawBall(frame.ball);
      drawKeeper(frame ? frame.keeper : idleKeeperPose(), kit);
      drawGoalFront();
      if (frame && !frame.behind) drawBall(frame.ball);
      else if (!frame) drawBall({ x: spot.x, y: spot.y, r: R0, spin: 0, shadow: true, gx: spot.x, gy: spot.y, h: 0 });
      if (frame && frame.ball && frame.ball.x === spot.x && frame.ball.y === spot.y) { /* ball still on the spot */ }
      if (frame) drawBoot(frame.bootPhase, kits[state.kickerSide === 1 ? 'b' : 'a']);
      drawZoneGrid();
      drawParticles();
      c2.restore();
      drawBanner();
      drawVignette();
    }

    function idleKeeperPose() {
      var p = state.keeperPose;
      if (p !== IDLE) {
        // return to the line after a dive
        var k = clamp((T - (state.keeperReturnAt || 0)) / 0.45, 0, 1);
        if (k >= 1) { state.keeperPose = IDLE; return IDLE; }
        return poseMix(p, IDLE, easeOutCubic(k));
      }
      var sway = Math.sin(T * 1.4) * 9;
      return {
        x: IDLE.x + sway, y: IDLE.y, tilt: Math.sin(T * 1.4) * 0.03,
        armR: IDLE.armR - 0.3 + Math.sin(T * 2.1) * 0.12, armL: IDLE.armL + 0.3 - Math.sin(T * 2.1) * 0.12, legR: 0.24, legL: -0.24
      };
    }

    function loop(ts) {
      if (destroyed) return;
      raf = root.requestAnimationFrame(loop);
      if (!running) { last = ts; return; }
      var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0.016;
      last = ts;
      update(dt);
      draw();
    }

    // ---------------------------------------------------------------- pointer input
    function toCanvas(ev) {
      var r = canvas.getBoundingClientRect();
      return { x: (ev.clientX - r.left) * (W / r.width), y: (ev.clientY - r.top) * (H / r.height) };
    }
    var zoneListeners = [];
    function onMove(ev) {
      if (state.mode === 'idle') { state.hover = -1; return; }
      var p = toCanvas(ev);
      state.hover = G.zoneAt(p.x, p.y, 6);
      canvas.style.cursor = state.hover >= 0 ? 'pointer' : 'default';
    }
    function onLeave() { state.hover = -1; canvas.style.cursor = 'default'; }
    function onDown(ev) {
      if (state.mode === 'idle') return;
      var p = toCanvas(ev);
      var z = G.zoneAt(p.x, p.y, 6);
      state.hover = ev.pointerType === 'mouse' ? z : -1;
      if (z >= 0) zoneListeners.forEach(function (fn) { fn(z); });
    }
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('pointerdown', onDown);

    // ---------------------------------------------------------------- public API
    resize();
    ensureLayers();
    raf = root.requestAnimationFrame(loop);

    return {
      resize: resize,
      setKits: function (a, b) { if (a) kits.a = a; if (b) kits.b = b; },
      setMode: function (mode) { state.mode = mode; state.hover = -1; state.focus = -1; if (mode === 'idle') canvas.style.cursor = 'default'; },
      setFocus: function (z) { state.focus = z; },
      setKeys: function (on) { state.showKeys = !!on; },
      setReducedMotion: function (v) { reduced = !!v; bgCache = null; },
      onZone: function (fn) { zoneListeners.push(fn); return function () { zoneListeners = zoneListeners.filter(function (f) { return f !== fn; }); }; },
      setKeeperSide: function (side) { state.keeperSide = side; },
      setMood: function (m) { state.moodTarget = clamp(m, 0, 1); },
      showBanner: function (text, kind) {
        var styles = {
          goal: { color: '#7bff8a', edge: '#ffffff' }, saved: { color: '#74c0fc', edge: '#ffffff' },
          miss: { color: '#ffb347', edge: '#ffffff' }, win: { color: '#ffd23f', edge: '#ffffff', size: 64, y: 150 },
          lose: { color: '#ff7b7b', edge: '#ffffff', size: 64, y: 150 }, info: { color: '#ffffff', edge: '#74c0fc', size: 52, y: 130 }
        };
        var s = styles[kind] || styles.info;
        state.banner = { text: text, t0: T, dur: kind === 'win' || kind === 'lose' ? 3.2 : 1.5, color: s.color, edge: s.edge, size: s.size, y: s.y, tilt: (kind === 'goal' ? -0.04 : 0) };
      },
      celebrate: function () { state.moodTarget = 1; if (!reduced) confetti(110); cue('cheer'); },
      // play one kick. rec: { n, kick, dive, result }; opts: { kickerSide, slow, quick, speed }
      playKick: function (rec, opts) {
        opts = opts || {};
        return new Promise(function (resolve) {
          if (state.anim && state.anim.resolve) state.anim.resolve();
          state.kickerSide = opts.kickerSide || 0;
          state.keeperSide = 1 - state.kickerSide;
          state.net = null;
          state.mode = 'idle';
          var a = makeAnim(rec, opts);
          a.keeperFrom = state.keeperPose === IDLE ? { x: IDLE.x, y: IDLE.y, tilt: 0, armR: IDLE.armR, armL: IDLE.armL, legR: 0.2, legL: -0.2 } : state.keeperPose;
          a.resolve = resolve;
          state.anim = a;
          state.keeperReturnAt = Infinity;
          if (opts.afterHook) a.afterHook = opts.afterHook;
        }).then(function () { state.keeperReturnAt = T + 0.2; });
      },
      // jump to the end of the running animation
      skip: function () {
        var a = state.anim;
        if (!a) return;
        var strike = a.tRun, arrive = a.tRun + a.flight;
        if (a.tk < arrive + 0.05) a.tk = Math.max(a.tk, arrive - 0.02);
        else a.tk = Math.max(a.tk, a.end - 0.25);
      },
      isBusy: function () { return !!state.anim; },
      setSpeed: function (s) { if (state.anim) state.anim.speed = s; },
      pause: function (v) { running = !v; },
      destroy: function () {
        destroyed = true; root.cancelAnimationFrame(raf);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerleave', onLeave);
        canvas.removeEventListener('pointerdown', onDown);
      },
      // for screenshots and tests: show the kick at an exact moment, clock stopped
      debugFreeze: function (rec, opts, tk) {
        running = false;
        state.mode = 'idle'; state.hover = -1; state.focus = -1;
        state.net = null; state.particles = []; state.sparks = [];
        var a = makeAnim(rec, opts || {});
        a.tk = tk; state.anim = a;
        state.kickerSide = (opts && opts.kickerSide) || 0; state.keeperSide = 1 - state.kickerSide;
        var arrive = a.tRun + a.flight;
        if (tk >= arrive) {
          a.cues.arrive = true;
          if (rec.result === 'goal') { state.net = { x: a.target.x, y: a.target.y, t0: T - (tk - arrive), amp: 22 }; state.moodTarget = state.mood = 1; }
        }
        draw();
      },
      debugDraw: function () { draw(); }
    };
  };

  PA.sceneConstants = { IDLE: IDLE, divePose: divePose, glovePoint: glovePoint };
  if (typeof module !== 'undefined' && module.exports) module.exports = PA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
