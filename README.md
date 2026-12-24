# ⚽ Penalty Arena

**A penalty shootout game for people who write code.** Play against bots, watch bots play each other, or write your own bot
in JavaScript, test it in the page, and share it with a link. No server, no build step, no dependencies.

[![tests](https://github.com/mervekarakus00/penalty-arena/actions/workflows/test.yml/badge.svg)](https://github.com/mervekarakus00/penalty-arena/actions/workflows/test.yml)
![licence: MIT](https://img.shields.io/badge/licence-MIT-green)
![no dependencies](https://img.shields.io/badge/dependencies-none-blue)

**▶ Play: <https://mervekarakus00.github.io/penalty-arena/>**  ·  [Türkçe README](README.tr.md)

![Penalty Arena: a goal in the stadium](docs/screenshot-play.png)

## What is it?

You stand at the penalty spot. You pick one of six zones, the keeper dives to one of six zones, **at the same time**.
A shootout is five kicks each. Nobody can guess forever: whatever pattern you have, a clever opponent learns it.
That is why the best strategy is not a *move* but a *mix*, and why this little game is also a game-theory lab.

* **Play** against 12 bots, from "always shoots left" to a bot that tries to read your mind. Keyboard: `Q W E / A S D`.
* **Arena:** every bot plays every other bot, hundreds of shootouts, in parallel. Standings, head-to-head matrix, and a duel you can watch in the stadium.
* **Bot Lab:** write a bot in the browser, get errors with line numbers, test it against the whole field, play against it yourself,
  and send it to a friend as a link. Five templates to start from.
* **Pull requests welcome:** a bot is one file and one line. See [Add a bot](#add-your-bot-to-the-game).
* English and Turkish, sound, reduced-motion support, works on phones, works **offline**.

<p>
<img src="docs/screenshot-arena.png" alt="The Arena: standings and head-to-head matrix" width="49%">
<img src="docs/screenshot-lab.png" alt="The Bot Lab: code on the left, results against the field on the right" width="49%">
</p>

## Write your first bot in a minute

Open the **Bot Lab**, press **Check and run**, then change a few lines:

```js
function create(env) {
  return {
    name: 'Sneaky',
    kick(ctx) { return ctx.rng.pick([0, 2]); },   // always a top corner
    dive(ctx) {
      // dive where the opponent shot most often so far
      const count = [0, 0, 0, 0, 0, 0];
      ctx.theirKicks.forEach((z) => count[z]++);
      return count.indexOf(Math.max(...count));
    }
  };
}
```

Zones are numbered row by row: `0 1 2` along the top, `3 4 5` along the bottom. Your bot sees what its opponent did before (never what they will do) and
keeps its memory from one shootout to the next. The full reference is in **[docs/BOT_API.md](docs/BOT_API.md)**.

Or run it in the terminal: `node tools/arena.js my-bot.js --versus`

## Add your bot to the game

1. Copy `community/bots/example-lazy-keeper.js` to `community/bots/<handle>-<name>.js` and fill in the details.
2. Add the file's path to `community/manifest.js`.
3. Run `node --test`, then open a pull request.

Details and rules in **[CONTRIBUTING.md](CONTRIBUTING.md)**. Your bot will appear in everybody's Play menu and Arena. More ideas (languages, pitches, features):
**[ROADMAP.md](ROADMAP.md)**.

## The game theory in thirty seconds

The kicker wants the keeper to guess wrong, the keeper wants to guess right. In such a game any predictable player can be
exploited, so the unexploitable strategy is to be random **in the right proportions**: the *mixed-strategy equilibrium*
(von Neumann, Nash). This game computes it exactly with a small linear-programming solver, shows it on the **About** page, and ships
it as a bot, **Equilibrium**. Whatever the opponent does, it cannot do worse than break even on average (it wins about half the
shootouts against the strongest bots), and it does not try to exploit anybody. It is the yardstick the clever bots are measured
against: "kick edge" and "keep edge" in the tables are percentage points above or below it.

Real players come close to this: a study of thousands of professional penalty kicks found that kickers and keepers mix their choices
almost exactly as the theory predicts (Palacios-Huerta, *Professionals Play Minimax*, Review of Economic Studies, 2003).
The numbers inside this game (miss and save chances) are **invented for fun**: they are not real football statistics.
`python3 tools/verify_solver.py` checks the solver against SciPy.

## How it works

* **Plain JavaScript, classic `<script>` files.** No bundler, no framework, no `npm install`. Open `index.html` and it runs, even from a folder.
* **A deterministic engine** (`js/core.js`): seeded random numbers, so the same seed always gives the same match. That is what makes tournaments
  fair and bugs reproducible. Rules are pure data (`js/rulesets.js`).
* **Bots run in Web Workers** (`js/runner.js`, `js/sandbox.js`): no page access, no storage, no network (removed inside the worker, and
  forbidden again by the page's Content-Security-Policy). An endless loop is stopped. Read [SECURITY.md](SECURITY.md) for what this does and does not protect.
* **The stadium** (`js/scene.js`) is drawn procedurally on a canvas: crowd, rippling net, keeper poses, and all sounds are synthesised.
  There are no image, font or sound files.
* **90 automated tests** (`node --test`): rules and probabilities, the equilibrium (nobody can gain by deviating), every bot on every pitch,
  repeatability, the sandbox, line-number mapping, language files, and guards for the security promises.

```
index.html          the page            js/core.js        engine, solver, tournament maths
css/style.css       the look            js/rulesets.js    the four pitches (data)
js/app.js, ui-*.js  the interface       js/runner.js      what runs inside the worker
js/scene.js         the stadium         js/sandbox.js     talks to the workers (+ fallback)
js/lang-*.js        English, Turkish    bots/             the 12 classic bots
community/          bots from everyone  tests/, tools/    tests, command-line arena, solver check
```

## Develop

```bash
node --test                     # all tests (Node 20+)
node tools/arena.js             # a tournament in the terminal
python3 -m http.server 8000     # or just double-click index.html
```

## About this project

Made by [Merve Karakuş](https://github.com/mervekarakus00), an industrial engineering student, to have fun and to learn.
It was **built with the help of an AI assistant ("vibe coding")** and is covered by automated tests.
Inspired by bot arenas like Screeps, Battlesnake and CodinGame, and by the game theory of penalty kicks.

[MIT licence](LICENSE): use it, change it, teach with it. If you build something on top of it, I would love to see it.
