# Contributing to Penalty Arena

Thank you for stopping by! This project is small on purpose: plain JavaScript, no build step, no dependencies.
You can understand all of it in an afternoon, and you can add something to it in five minutes.

Be kind and patient with each other. Beginners are very welcome here, and so are first pull requests.

## Ways to help

| You want to... | Time | Where |
|---|---|---|
| Play it and report what felt wrong | 5 min | [open an issue](../../issues) |
| **Add a bot** to the game for everybody | 15 min | [Add a bot](#add-a-bot) |
| Translate the game into your language | 1 hour | [Add a language](#add-a-language) |
| Add a new pitch (rules variant) | 20 min | [Add a pitch](#add-a-pitch) |
| Fix or build something from the [roadmap](ROADMAP.md) | varies | pick an idea, comment on it, go |

## Run it on your computer

There is nothing to install.

* **Play:** double-click `index.html`. It works offline, straight from the folder.
  (If you like a local server: `python3 -m http.server 8000`, then open <http://localhost:8000>.)
* **Test:** `node --test` (Node 20 or newer). Every rule of the game, every bot, every language and the sandbox are covered.
* **Run tournaments in the terminal:** `node tools/arena.js` (see the top of that file for options).
* **Check the maths:** `python3 tools/verify_solver.py` solves every pitch again with SciPy and compares.

## Add a bot

The fastest way to be part of the project. Your bot will be in everyone's Play menu and Arena.

1. **Write and try it** in the Bot Lab (or locally). Use *Test against everyone* to see how it does.
   The complete reference is [docs/BOT_API.md](docs/BOT_API.md).
2. **Copy** `community/bots/example-lazy-keeper.js` to `community/bots/<your-handle>-<bot-name>.js`.
3. **Fill in** the `id` (lowercase words joined by dashes, unique), `name`, `author`, `emoji`, `level` (1 easy ... 5 hard),
   `group: 'community'`, and a short `blurb` in English and Turkish
   (if you do not write Turkish, copy the English text into `tr`: a maintainer will translate it).
4. **Make `create` self-contained.** Everything it needs lives inside it (it is turned into text and rebuilt inside
   a worker). Helpers and constants go *inside* `create`. The Bot API page shows how to turn a Lab bot into a file.
5. **Register it:** add the file path to `community/manifest.js` (one line, keep the list sorted).
6. **Run `node --test`.** The tests check your bot on every pitch: valid moves only, fast, repeatable, complete metadata,
   and no network, page or `eval` code. Then try `node tools/arena.js community/bots/<your-file>.js --versus`.
7. **Open a pull request.** Say in two lines how your bot thinks.

Rules for bots: it must be your own work (or credit its source), it will be shared under the MIT licence, it must not try to
reach outside its sandbox, and its name and blurb must be friendly for everyone.

## Add a language

1. Copy `js/lang-en.js` to `js/lang-xx.js` (`xx` is the two-letter code, for example `de`). Translate the **values**.
   Keep the keys, and keep the `{placeholders}` exactly as they are.
2. Set the language's own name: `PA.langName.xx = 'Deutsch';`
3. Add `<script src="js/lang-xx.js"></script>` in `index.html`, next to the other language files.
4. Translate the `{ en, tr }` texts of the bots (`bots/*.js`), the pitches (`js/rulesets.js`) and the templates
   (`js/templates.js`) by adding an `xx` entry. Missing entries fall back to English, so you can do this step later.
5. `node --test tests/i18n.test.js` lists every key you forgot, every placeholder you changed and every text that is not used.

The language buttons in the header appear by themselves.

## Add a pitch

A pitch is data: two tables of probabilities in `js/rulesets.js` (chance of missing the target for each zone, chance
that the keeper saves for each pair of zones). Add an entry with `id`, `name`, `blurb` (English and Turkish) and the numbers, and
`node --test tests/rulesets.test.js` checks the shape. The Equilibrium bot solves your new game by itself, so every pitch
has a perfect opponent from day one. (Idea: a pitch where the keeper is tall, or a very windy day.)

## Code style

* **Classic scripts, no modules, no build step.** The page works from a `file://` address; the code is plain `<script>` files that share the `PA` object.
* The **core** (`js/core.js`, `js/rulesets.js`, `js/runner.js`, the bots) is written in conservative ES5 style, because
  part of it is turned into text and run inside a worker. The **interface** files (`js/ui-*.js`, `js/app.js`, `js/scene.js`) may use modern JavaScript.
* Show text with `textContent` / the `PA.dom.el` helper, **never `innerHTML`**: a bot name must never become markup.
* Type Turkish characters directly in the files. Do not use CSS `text-transform: uppercase` on text that may be Turkish.
* Keep it readable: short functions, comments that say *why*.
* No new dependencies, no network requests, no analytics.

## Pull request checklist

* [ ] `node --test` is green.
* [ ] If you touched anything the player sees: you opened `index.html` and tried it, in English and in one more language.
* [ ] Texts are in the language files, not in the code.
* [ ] New behaviour has a test, or you said why not.
* [ ] You are happy for your work to be shared under the MIT licence.

Questions are welcome: open an issue and say what you are trying to do.
