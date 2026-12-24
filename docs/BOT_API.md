# Bot API

A bot is a small JavaScript object with two functions: one decides **where to shoot**, the other **where to dive**.
This page is the complete reference. If you prefer to learn by doing, open the **Bot Lab** in the game and load a template.

```js
function create(env) {
  return {
    name: 'My Bot',               // shown in the game (max 28 characters)
    author: 'You',                // optional (max 40)
    description: 'One line.',     // optional (max 200)

    kick(ctx) { return ctx.rng.int(6); },   // where to shoot: a zone, 0-5
    dive(ctx) { return ctx.rng.int(6); }    // where to dive:  a zone, 0-5
  };
}
```

`create(env)` is called once per match. Everything you keep in variables inside `create` is your bot's **memory**
between kicks (and between the shootouts of a match).
You can define only `kick` or only `dive`; the missing role then plays a random zone, without counting as a fault.

## Zones

The goal has six zones, numbered row by row, top first:

```
 0 TL   1 TC   2 TR        top row
 3 BL   4 BC   5 BR        bottom row
```

Return the number (`0`–`5`) or the text (`"TL"`, `"TC"`, `"TR"`, `"BL"`, `"BC"`, `"BR"`). Anything else is a **fault**:
the game plays a random zone for you, counts the fault, and shows the first message in the Bot Lab.
A fault never disqualifies a bot.

## The rules of one kick

The kicker and the keeper choose **at the same time**. Then the game draws the result:

```
P(goal) = (1 - miss[kick]) * (1 - save[kick][dive])
```

* `miss[k]`: the chance that a shot aimed at zone `k` goes wide, over, or hits the post. Corners are riskier.
* `save[k][d]`: the chance that a keeper diving to zone `d` stops an on-target shot at zone `k`.
  Diving the right way saves most, but never all.

A shootout is five kicks each, taken in turns, and stops early when one side cannot catch up.
If it is level, **sudden death** follows, one kick each until someone is ahead after an equal number of kicks.
In a match, the side that kicks first alternates from shootout to shootout. The four pitches
(Classic, Rainy night, Rookie keeper, Crosswind) only change the two tables above; see `js/rulesets.js`.
All numbers are invented for fun.

## `env` (the argument of `create`)

| Field | What it is |
|---|---|
| `env.rules.id` | name of the pitch, e.g. `"classic"` |
| `env.rules.miss` | array of 6 numbers: chance that a shot at each zone is off target |
| `env.rules.save` | 6×6 array: `save[kickZone][diveZone]` |
| `env.rules.goal` | 6×6 array: `(1 - miss) * (1 - save)`, the chance of a goal |
| `env.zones` | `["TL","TC","TR","BL","BC","BR"]` |
| `env.equilibrium()` | `{ value, kick, dive }`: the unexploitable mix of this pitch (see below) |
| `env.solve(matrix)` | solves a zero-sum matrix game (the row player wants high numbers): `{ value, row, col }` with the best mix for each side |

## `ctx` (the argument of `kick` and `dive`)

| Field | Meaning |
|---|---|
| `ctx.role` | `"kick"` or `"dive"`: what you are being asked to do now |
| `ctx.rng` | your random number generator, see below |
| `ctx.shootout`, `ctx.shootouts` | number of the current shootout, and how many the match has |
| `ctx.score.me`, `ctx.score.them` | goals in the current shootout |
| `ctx.taken.me`, `ctx.taken.them` | kicks taken so far in the current shootout |
| `ctx.sudden` | `true` in sudden death |
| `ctx.last` | the previous kick of the match, or `null` (see `history`) |
| `ctx.history` | every kick of the match so far, oldest first: `{ role, kick, dive, result, shootout }` |
| `ctx.myKicks` | zones **you** shot at, oldest first |
| `ctx.myDives` | zones **you** dived to |
| `ctx.theirKicks` | zones the **opponent** shot at (when you were the keeper) |
| `ctx.theirDives` | zones the **opponent keeper** dived to (when you were the kicker) |

* In `history`, `role` is **your** role in that kick, `kick` and `dive` are the two zones, and `result` is
  `"goal"`, `"saved"` or `"miss"`.
* Your bot **keeps its memory across the shootouts of a match**: a bot that learns its opponent gets better as a match goes on.
  This is what makes long tournaments interesting.
* You see what the opponent *did*, never what they *will do*. The kick and the dive are decided together.

### Random numbers: `ctx.rng`

Use `ctx.rng`, not `Math.random()`. Both are seeded during a call, but `ctx.rng` is the supported way and makes every
match **repeatable**: the same seed gives the same match, which is how tournaments and tests stay fair.

| Method | Returns |
|---|---|
| `ctx.rng.next()` | a number in `[0, 1)` |
| `ctx.rng.int(n)` | an integer `0 … n-1`, e.g. `ctx.rng.int(6)` |
| `ctx.rng.chance(p)` | `true` with probability `p` |
| `ctx.rng.pick(array)` | a random element |
| `ctx.rng.weighted(weights)` | an index, chosen with the given weights (they do not need to sum to 1) |

## Time and limits

* A call should take far less than a millisecond. The Bot Lab shows your average thinking time (the guide limit is **50 ms** per call; slower calls are counted in the match result).
* A bot that never returns (an endless loop) is stopped: the page ends its worker after a few seconds and says so.
* Your bot runs in a **Web Worker**: no page, no storage, no network (`fetch`, `XMLHttpRequest`, `WebSocket`,
  `importScripts`, `indexedDB`... are removed). `console.log` works: the Bot Lab shows what you print (first 60 lines).
* Avoid `Date.now()` and anything that changes from run to run: your bot becomes unrepeatable.
* The tournament never crashes because of a bot: an exception or a nonsense value is a fault, and the match goes on.

## Two ways to write a bot file

### 1. In the Bot Lab (a script)

Your code is a script that **defines `create`**. Helpers and constants may live outside it:

```js
const ORDER = [0, 1, 2, 5, 4, 3];
function nextZone(i) { return ORDER[i % ORDER.length]; }

function create(env) {
  let n = 0;
  return {
    name: 'Clock',
    kick() { return nextZone(n++); },
    dive(ctx) { return ctx.rng.int(6); }
  };
}
```

Use **Check and run**, **Test against everyone**, **Play against it**, **Add to the Arena**, or **Share link**.

### 2. As a community bot (a file in the repository)

A community file registers itself with `PA.registerBot(meta, create)`. Here, `create` must be **self-contained**: no
variables from outside the function, because it is turned into text and rebuilt inside a worker. Put helpers *inside* `create`.

```js
PA.registerBot({
  id: 'clock',                    // lowercase words joined by dashes, unique
  name: 'Clock',
  author: 'Your name',
  emoji: '\uD83D\uDD70\uFE0F',    // one emoji for the card
  level: 2,                       // 1 (easy) .. 5 (hard)
  group: 'community',
  blurb: {
    en: 'Walks around the goal in a fixed circle, one zone per kick.',
    tr: 'Her vuruşta bir bölge, kalenin etrafında sabit bir daire çizer.'
  }
}, function create(env) {
  var order = [0, 1, 2, 5, 4, 3], n = 0;      // helpers live INSIDE create
  return {
    name: 'Clock',
    kick() { return order[n++ % order.length]; },
    dive(ctx) { return ctx.rng.int(6); }
  };
});
```

**Turn a Lab bot into a community file:** (1) wrap your script in `function create(env) { ... }`, moving the helpers
inside; (2) put it in the second argument of `PA.registerBot`; (3) save as `community/bots/<handle>-<name>.js`;
(4) add the path to `community/manifest.js`. See [CONTRIBUTING.md](../CONTRIBUTING.md).

## Ideas that work (and what beats them)

* **Random** (`ctx.rng.int(6)`): never loses badly, never wins. About 50% against everyone.
* **Fixed or patterned** bots (`Lefty`, `Metronome`, `Copycat`): easy prey for anything that counts.
* **Counting** (`Statistician`): shoots where the keeper rarely dives. Beaten by a bot that mixes.
* **Pattern spotting** and **mind reading**: look for "after X the opponent does Y". Beaten by a bot with no pattern.
* **Equilibrium** (`env.equilibrium()`): shoot and dive with the unexploitable mix. It cannot be beaten *on average*,
  and it cannot beat a weak bot by much either. It is the baseline all clever bots are measured against.

Why the equilibrium is the right yardstick: in a game where both sides choose simultaneously and the kicker
wants the opposite of what the keeper wants, any predictable bot can be exploited; the only unexploitable
strategy is to be random in the *right proportions*. That is the mixed-strategy equilibrium of game theory
(von Neumann, Nash). Studies of professional penalties find that real players come close to it
(Palacios-Huerta, "Professionals Play Minimax", *Review of Economic Studies*, 2003).

```js
function create(env) {
  const eq = env.equilibrium();             // { value, kick: [6 weights], dive: [6 weights] }
  return {
    name: 'Nash fan',
    kick(ctx) { return ctx.rng.weighted(eq.kick); },
    dive(ctx) { return ctx.rng.weighted(eq.dive); }
  };
}
```

## Test your bot outside the browser

```bash
node tools/arena.js my-bot.js --versus      # your bot against every other bot
node tools/arena.js my-bot.js --shootouts 301 --rules rainy
```

Both file formats are accepted. The tool runs each match in a Node `vm` context with a time limit. Node's `vm` is **not** a
security boundary: read a bot before you run it, as you would any code.
