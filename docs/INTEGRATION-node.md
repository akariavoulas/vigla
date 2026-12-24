# Node.js recorder

The recorder runs inside programs on Node.js 18 or later. Building this checkout needs Node.js 22.13 or later. The package is an ES module: a CommonJS program on Node 18 or 20 loads it with `await import("@vigla/node")`. Run `npm install && npm run build` in the checkout. Run `docker compose exec collector vigla app create worker --lang en` for a server app, without a browser origin. Set the public collector URL before creating the app.

In your server project run `npm install /path/to/vigla/packages/node`. Import `import * as Vigla from '@vigla/node'` and paste the printed init line near the start of the server entry point. Use a short release and environment label. Keep the built package intact, including dist/crash.js. Exclude it from single-file bundling. Use the Node runtime for Next.js server code.

- Add `heartbeat: true` to init for a continuously running server. The first beat is immediate. The default interval is 300000 ms. Set `interval` from 2000 to 86400000 ms. The collector waits two intervals and another 60000 ms before reporting silence. It reports the return once. Use one app per service, since one healthy instance can mask another's failure. Leave beats off for short-lived jobs.
- Use `Vigla.capture(err)` from an existing catch block or rejection handler. It does not rethrow. Your application decides how to handle the original error.
- Run a deliberate invariant check, for example `Vigla.check("Totals", () => actual === expected)`. This observes false results, thrown exceptions and rejected promises. Arbitrary incorrect outputs need such a check.
- `Vigla.disable()` stops this process's recorder session. The remote switch takes effect on receipt of the next successful configuration response.

The recorder subscribes to uncaughtExceptionMonitor. It preserves the host's decision to exit or recover. Unhandled rejections that become fatal are observed here. When your program has its own `unhandledRejection` listener the recorder listens beside it, and stops when you remove yours, so the default is never changed. With `--unhandled-rejections=warn` or `none` and no listener, a rejection is not observed. Ordinary sends use unreferenced timers and sockets. Whatever is still waiting when the process ends goes to a separate silent helper with a 2.5 s deadline: after a crash, after `process.exit`, and after a short program that simply ends. A killed process, a crash of the engine itself (out of heap memory, a native fault), blocked child processes and a power loss send nothing. Only a missing heartbeat reveals those.

In Electron and in single-file executables the helper is not started, because it would start your application again. Use `persist: true` there: the crash is delivered at the next start.

The default queue lives in memory. With `persist: true`, a dedicated private directory stores scrubbed unsent events. Set `directory` to a separate path per process, default .vigla-queue. Avoid shared or untrusted directories. The queue is unencrypted, writes are asynchronous and crash recovery is best effort. Replays use the current session ID. [Privacy](PRIVACY.md) covers the trade-offs.

## The developer's own error message (off by default)

By default only words from a fixed technical list leave the device, so an error such as "Invoice total mismatch" arrives without its sentence. To receive the sentence for one app, switch it on in two places: pass `messages: true` to `Vigla.init`, and run `vigla app messages-on <app>` on the collector (`messages-off` switches it back). Both are needed. With either one off, only the fixed words are kept.

With messages on, the same patterns are still removed (e-mail addresses, phone and account numbers, tokens, addresses, home folders), letters of any language stay, and quoted text stays only when it looks like a name from the code. A personal name written as plain words in an error message cannot be recognized and will pass. Switch messages on only for an app whose error messages you wrote yourself and that do not include what users type, say or upload.
