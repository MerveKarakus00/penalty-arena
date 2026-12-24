/*!
 * Penalty Arena - sound
 *
 * Every sound is synthesized with the Web Audio API: no audio files, so the whole game
 * stays tiny and works offline. The sounds are deliberately simple (a whistle is two
 * sine waves and a wobble, a crowd is filtered noise).
 *
 *   var audio = PA.createAudio();
 *   audio.unlock();            // from a click or key press (browsers insist)
 *   audio.play('kick');        // whistle kick dive net save post miss cheer ahh groan click win lose
 *
 * MIT License - see LICENSE.
 */
(function (root) {
  'use strict';
  var PA = root.PA || (root.PA = {});

  PA.createAudio = function () {
    var store = PA.dom && PA.dom.store;
    var muted = store ? !!store.get('muted', false) : false;
    var ctx = null, master = null, noise = null, amb = null, ambGain = null;
    var VOLUME = 0.85;

    function ensure() {
      if (ctx) {
        if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume(); } catch (e) { /* ignore */ } }
        return ctx;
      }
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { ctx = null; return null; }
      master = ctx.createGain();
      master.gain.value = muted ? 0 : VOLUME;
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
      master.connect(comp); comp.connect(ctx.destination);
      var len = ctx.sampleRate, buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      noise = buf;
      return ctx;
    }

    // ---- building blocks
    function env(g, t0, attack, peak, hold, release) {
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
      g.gain.setValueAtTime(Math.max(0.0002, peak), t0 + attack + hold);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
    }
    function tone(type, f0, f1, t0, dur, gain, filterHz) {
      var o = ctx.createOscillator(), g = ctx.createGain(), out = g;
      o.type = type;
      o.frequency.setValueAtTime(f0, t0);
      if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      env(g, t0, 0.005, gain, 0, dur);
      if (filterHz) {
        var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterHz;
        o.connect(f); f.connect(g);
      } else o.connect(g);
      out.connect(master);
      o.start(t0); o.stop(t0 + dur + 0.05);
      return o;
    }
    // filtered noise: type 'bandpass' | 'lowpass' | 'highpass', frequency glides f0 -> f1
    function hiss(type, f0, f1, q, t0, attack, hold, release, gain) {
      var s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise; s.loop = true;
      f.type = type; f.Q.value = q;
      f.frequency.setValueAtTime(f0, t0);
      if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + attack + hold + release);
      env(g, t0, attack, gain, hold, release);
      s.connect(f); f.connect(g); g.connect(master);
      s.start(t0, Math.random() * 0.5); s.stop(t0 + attack + hold + release + 0.05);
    }

    var sounds = {
      whistle: function (t) {
        [[0, 0.13], [0.2, 0.42]].forEach(function (p) {
          var t0 = t + p[0], dur = p[1];
          [2850, 3010].forEach(function (f) {
            var o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
            o.type = 'sine'; o.frequency.value = f;
            lfo.frequency.value = 27; lg.gain.value = 0.045;
            env(g, t0, 0.015, 0.07, Math.max(0, dur - 0.08), 0.06);
            lfo.connect(lg); lg.connect(g.gain);
            o.connect(g); g.connect(master);
            o.start(t0); o.stop(t0 + dur + 0.1); lfo.start(t0); lfo.stop(t0 + dur + 0.1);
          });
        });
      },
      kick: function (t) {
        tone('sine', 170, 48, t, 0.16, 0.95);
        hiss('lowpass', 1500, 400, 0.7, t, 0.003, 0.01, 0.07, 0.45);
      },
      dive: function (t) { hiss('bandpass', 450, 1700, 1.1, t, 0.04, 0.06, 0.3, 0.22); },
      net: function (t) {
        hiss('highpass', 1800, 900, 0.7, t, 0.004, 0.05, 0.55, 0.25);
        tone('sine', 110, 60, t, 0.14, 0.35);
      },
      save: function (t) {
        hiss('bandpass', 1900, 1500, 1.3, t, 0.002, 0.02, 0.07, 0.7);
        tone('sine', 130, 70, t, 0.12, 0.55);
      },
      post: function (t) {
        [[780, 0.55, 0.32], [1170, 0.35, 0.22], [1960, 0.22, 0.14]].forEach(function (p) { tone('sine', p[0], p[0] * 0.995, t, p[1], p[2]); });
        hiss('highpass', 3000, 3000, 0.7, t, 0.001, 0.005, 0.03, 0.3);
      },
      groan: function (t) {
        var o = tone('sawtooth', 300, 185, t, 0.85, 0.11, 700);
        o.detune.value = 8;
        tone('sawtooth', 227, 140, t, 0.85, 0.08, 600);
        hiss('bandpass', 600, 400, 0.6, t, 0.12, 0.35, 0.5, 0.12);
      },
      cheer: function (t) {
        hiss('bandpass', 700, 900, 0.5, t, 0.35, 0.55, 1.5, 0.42);
        hiss('bandpass', 1900, 1500, 0.7, t + 0.05, 0.3, 0.45, 1.3, 0.2);
        hiss('lowpass', 400, 300, 0.7, t, 0.3, 0.6, 1.5, 0.18);
      },
      ahh: function (t) { hiss('bandpass', 950, 650, 0.8, t, 0.18, 0.2, 0.8, 0.2); },
      click: function (t) { tone('square', 760, 520, t, 0.04, 0.05, 2500); },
      win: function (t) {
        [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { tone('triangle', f, f, t + i * 0.12, 0.5, 0.2); });
        sounds.cheer(t + 0.1);
      },
      lose: function (t) {
        [392, 349.23, 311.13, 261.63].forEach(function (f, i) { tone('sawtooth', f, f * 0.98, t + i * 0.2, 0.45, 0.12, 900); });
        sounds.groan(t + 0.1);
      }
    };
    sounds.miss = sounds.groan;
    sounds.run = function () { /* a cue only: the crowd hushes, see hush() */ };

    function startAmbient() {
      if (amb || !ctx) return;
      amb = ctx.createBufferSource(); ambGain = ctx.createGain();
      var f = ctx.createBiquadFilter();
      amb.buffer = noise; amb.loop = true;
      f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.4;
      ambGain.gain.value = 0.0001;
      amb.connect(f); f.connect(ambGain); ambGain.connect(master);
      amb.start();
    }

    return {
      supported: !!(root.AudioContext || root.webkitAudioContext),
      // call from a user gesture (pointerdown / keydown)
      unlock: function () { ensure(); },
      play: function (name) {
        if (muted) return;
        if (!ensure() || !sounds[name]) return;
        try { sounds[name](ctx.currentTime + 0.01); } catch (e) { /* a sound must never break the game */ }
      },
      // crowd murmur under everything: on = stadium atmosphere, off = silence
      ambient: function (on) {
        if (!ensure()) return;
        startAmbient();
        if (ambGain) ambGain.gain.setTargetAtTime(on && !muted ? 0.05 : 0.0001, ctx.currentTime, 0.4);
      },
      // the crowd holds its breath while the kicker runs up
      hush: function (on) {
        if (ambGain && ctx && !muted) ambGain.gain.setTargetAtTime(on ? 0.012 : 0.05, ctx.currentTime, on ? 0.15 : 0.5);
      },
      setMuted: function (v) {
        muted = !!v;
        if (store) store.set('muted', muted);
        if (ctx && master) master.gain.setTargetAtTime(muted ? 0 : VOLUME, ctx.currentTime, 0.03);
      },
      isMuted: function () { return muted; },
      toggle: function () { this.setMuted(!muted); return muted; }
    };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = PA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
