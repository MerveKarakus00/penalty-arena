# Roadmap and ideas

These are ideas, not promises. Pick one, comment on it in an issue (so nobody does it twice), and go.
Each line says roughly what you would touch. New here? Start with the first group.

## Good first issues

* **A new language.** Copy `js/lang-en.js`, translate the values, add one `<script>` line. The tests list what is missing.
  German, Spanish, French, Portuguese, Arabic, Japanese... ([how](CONTRIBUTING.md#add-a-language))
* **A new bot.** One file in `community/bots/` and one line in the manifest. A Markov-chain bot? A bot that
  tries to exploit the Statistician? A bot that plays the equilibrium for the *wrong* pitch? ([how](CONTRIBUTING.md#add-a-bot))
* **A new pitch.** Two tables of numbers in `js/rulesets.js`: a very windy day, a tiny goal, a keeper with long arms,
  a "golden goal" rule. The Equilibrium bot solves it by itself.
* **More commentary.** After each kick the game prints one templated line (`res.line` in `js/lang-*.js`). Several variants per result, picked by seed, would make long sessions friendlier.
* **A keyboard help overlay** (press `?`) listing Q W E / A S D, Space, Esc and the number keys.
* **Better screen-reader text** for the stadium canvas and the heat maps (`js/scene.js`, `js/ui-*.js`).
* **A tidier README screenshot set** for another language.
* **Try it in Firefox and Safari** (so far only Chromium was tested) and open an issue with what you see: the board, the sounds, the Bot Lab, a shared link.

## A bit bigger

* **Two players on one keyboard (hot-seat).** Both humans choose secretly... on one screen. (A "look away" step, or each player uses their own keys and a screen cover.)
* **Replays from a link.** A seed plus two bots is enough to replay a duel exactly: `#duel=...`.
* **A ladder with ratings.** Keep an Elo rating for every bot in `localStorage`, updated after every game or tournament.
* **Export results.** Download the standings and the head-to-head matrix as CSV/JSON/PNG.
* **Bot packs.** Export and import all your saved Lab bots as one file.
* **Tournament formats.** Knock-out brackets, groups + finals, "league of 10 seeds" to average luck away.
* **A statistics page** that explains the equilibrium visually: the payoff table, the mix, and how far *your* play is from it.
* **Touch gestures:** swipe toward the zone you want to shoot at.
* **Dark / light / high-contrast themes**, with a switch in the header.
* **Sound packs** and an optional crowd-volume slider.
* **A sandbox self-check page** (`tools/browser-check.html`): open it in any browser, and it starts a worker with a hostile bot that tries `fetch`, `eval`, `import()`, the prototype chain and the file system, then prints a green/red table. Keep its policy identical to `index.html` (a test can compare the two).

## Ambitious

* **One sandbox per bot.** Today the two bots of a match share one Web Worker, which protects the page but not the *fairness* of a match
  (see [SECURITY.md](SECURITY.md)). A worker (or an opaque-origin `<iframe sandbox="allow-scripts">`) per bot, talking through messages, would fix it.
* **A community ladder without a server.** A GitHub Actions job that runs a nightly tournament of all `community/bots/`
  and publishes the table on GitHub Pages.
* **Bots in other languages.** A tiny interface for WebAssembly bots, so people can write them in Rust, C or Go.
* **Real data pitches.** Let people load their own kick statistics (CSV) and turn them into a pitch.
* **Learning bots that train in the Lab** against the whole field, with a progress chart.
* **Penalty "puzzles":** a fixed opponent with a hidden weakness, and a challenge to find and exploit it in the fewest kicks.

## Not planned

Accounts, ads, trackers, online servers that need maintenance, or anything that makes the game stop working offline.
