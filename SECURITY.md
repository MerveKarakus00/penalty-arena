# Security

Penalty Arena lets people **run code written by strangers** in their browser: bots from the Bot Lab, from shared links, and from
the community folder. This page says what protects you, how it was checked, and where the limits are.

## What protects you

1. **Bots run in a Web Worker, never on the page.** A worker has no access to the page, its DOM, your cookies or `localStorage`.
   A bot with an endless loop costs a worker, and the page ends that worker after a few seconds.
2. **The network is off twice over.**
   * Inside the worker these are removed before any bot code loads: `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`,
     `EventSource`, `importScripts`, `indexedDB`, `caches`, `BroadcastChannel`, `SharedWorker`, nested `Worker`s, `RTCPeerConnection`,
     `WebTransport`, `Request`, `Response`, the old `webkitRequestFileSystem` family, and `navigator.storage`, `navigator.locks` and
     `navigator.storageBuckets` (the way a worker reaches the origin-private file system).
     Several of these do not live on the worker's global object but on a **prototype above it** (`WorkerGlobalScope.prototype`),
     so they are removed all the way up the chain. (Our first version hid only the global one, and a real-browser test showed that
     `fetch` and `importScripts` could be read back from the prototype. That is fixed, and a test covers it.)
   * The page's Content-Security-Policy (a `<meta>` tag in `index.html`) starts from `default-src 'none'` and adds back only what the
     page needs. It includes `connect-src 'none'`, and workers started from a `blob:` address inherit it. Checked in Chromium
     (`file://` and `http://`): a raw worker's `fetch`, `XMLHttpRequest` and `WebSocket` were all refused.
3. **Bots cannot compile new code.** The policy has no `'unsafe-eval'`, so `eval` and `new Function` throw an `EvalError` inside the
   worker, and `import()` of a `data:` or other-origin address fails. A bot is compiled once, as part of the worker script, before it runs.
4. **Nothing runs by itself from a link.** A shared-bot link (`#bot=...`) only fills the editor and says so. You read the code, then press *Check and run*.
   Decoding is capped (40 000 bytes) so a link cannot be a decompression bomb.
5. **Text is never markup.** Bot names, authors and descriptions are shown with `textContent`. There is no `innerHTML` in the project,
   and the policy also refuses inline scripts, inline event handlers and inline styles, so injected script could not run even if a bug let markup through.
6. **A bot can never crash the game.** Exceptions and nonsense answers are counted as faults and the match goes on with a random zone.
7. **No data leaves your computer.** The game has no server, no analytics and no network requests. Your saved bots, trophies and settings live in your browser's `localStorage`.
8. **Browsers without workers** use a fallback that runs only the bots in the project's own `bots/` folder in the page.
   Community bots and anything typed in the Bot Lab are refused there instead.

## How it was checked

* `node --test` runs `tests/security.test.js`. It checks that the policy directives are there and nothing weaker slipped in (no `unsafe-eval`,
  no remote host, no wildcard); that the page has no inline script or handler; that nothing in `js/` uses `innerHTML`, `eval` or
  `new Function`; that the network words appear only in the worker's removal list; that the
  scrub runs before the core and the bots; and that a bot in a clean Node context sees every removed name as `undefined`,
  including names that sit on a prototype above the global. The tests were also run against deliberately broken versions to make sure they fail.
* By hand, in headless Chromium on both `file://` and `http://`, with a raw worker running the game's real runner script and a hostile bot:
  `fetch`, `XMLHttpRequest`, `WebSocket` and `importScripts` were refused, `eval` and `new Function` threw, `import()` of a `data:` URL and of
  another origin failed, and none of the removed names could be found on the prototype chain. These checks need a real browser, so they are
  not part of `node --test`. A one-click self-check page would make them repeatable by anyone (see [ROADMAP.md](ROADMAP.md)).

## What does *not* protect you (honest limits)

* **The sandbox is the browser's.** Everything above rests on Web Workers and the CSP working as designed. A bug in your browser could break it; keep your browser updated.
* **Bots share a worker.** Two bots that play each other run in one worker, together with the game's own runtime code. A malicious bot can look at
  or change the other bot's variables, change built-in functions, overwrite the worker's message handler, or **send forged results** back to the page.
  That protects the *page and your computer* (a worker can do none of the things above), not the *fairness of a ranking*.
  Treat the results of tournaments with unknown bots as a game, not a proof.
* **The removal list is a list.** Whatever is not on it still exists in a worker: timers, `crypto`, WebGPU, `OffscreenCanvas` and so on.
  None of it reaches the network or the page, and the policy is the second layer, but browsers add APIs every year and a blocklist is never complete.
  A stricter design (one tiny sandbox per bot) is listed in [ROADMAP.md](ROADMAP.md).
* **`script-src 'self'` still lets a bot `import()` a script that the site itself hosts.** Those are the project's own files; they cannot reach the network either.
* **A bot can use CPU, GPU and memory** for as long as it lives (a few seconds) before it is stopped. A greedy bot can slow the tab down or fill its memory.
* **Only Chromium was tested.** Firefox and Safari read some policy keywords a little differently (`'self'` on `file://` pages, for one).
  If the game's scripts cannot start there, the page shows a short note after four seconds instead of staying blank. Reports and fixes are welcome.
* **Shared storage on GitHub Pages.** A project page shares its origin (`yourname.github.io`) with every other project page of the same account, and with it `localStorage`.
  Penalty Arena keeps only bots, trophies and settings there, under keys that start with `pa:`. Do not put secrets in it, and do not host untrusted pages on the same account.
* **`tools/arena.js` uses Node's `vm`, which is not a security boundary.** Read a bot before you run it on the command line.
* Before **sharing a bot link** with someone, remember that they will see (and may run) your code, as with any code.

## Reporting a problem

If you find a way to make a bot read the page, reach the network, or run code without the user pressing a button, please
tell us privately first: use **Security -> Report a vulnerability** on the GitHub repository. If that button is not there,
open a normal issue that says only "security problem, please contact me", without details, and we will find a private way.

## Ideas to make it stronger

See [ROADMAP.md](ROADMAP.md): one sandbox per bot (an opaque-origin `<iframe sandbox>` or a worker for each), so that bots in one match cannot see each other,
and a self-check page that runs the attacks above in whatever browser you open it in.
