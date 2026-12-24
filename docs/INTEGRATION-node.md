# Node.js recorder

Use Node.js 26. Run `npm install && npm run build` in the checkout. Run `docker compose exec collector vigla app create worker --lang en` for a server app, without a browser origin. Set the public collector URL before creating the app.

In your server project run `npm install /path/to/vigla/packages/node`. Import `import * as Vigla from '@vigla/node'` and paste the printed init line near the start of the server entry point. Use a short release and environment label. Keep the built package intact, including dist/crash.js. Exclude it from single-file bundling. Use the Node runtime for Next.js server code.

- Add `heartbeat: true` to init for a continuously running server. The first beat is immediate. The default interval is 300000 ms. Set `interval` from 2000 to 86400000 ms. The collector waits two intervals and another 60000 ms before reporting silence. It reports the return once. Use one app per service, since one healthy instance can mask another's failure. Leave beats off for short-lived jobs.
- Use `Vigla.capture(err)` from an existing catch block or rejection handler. It does not rethrow. Your application decides how to handle the original error.
- Run a deliberate invariant check, for example `Vigla.check("Totals", () => actual === expected)`. This observes false results, thrown exceptions and rejected promises. Arbitrary incorrect outputs need such a check.
- `Vigla.disable()` stops this process's recorder session. The remote switch takes effect on receipt of the next successful configuration response.

The recorder subscribes to uncaughtExceptionMonitor. It preserves the host's decision to exit or recover. Unhandled rejections that become fatal are observed here. A host rejection listener or nonfatal rejection mode can prevent observation. Ordinary sends use unreferenced timers and sockets. A fatal send uses a separate silent helper with a 2.5 s deadline. Exiting quickly, blocked child processes and abrupt machine shutdown can lose data.

The default queue lives in memory. With `persist: true`, a dedicated private directory stores scrubbed unsent events. Set `directory` to a separate path per process, default .vigla-queue. Avoid shared or untrusted directories. The queue is unencrypted, writes are asynchronous and crash recovery is best effort. Replays use the current session ID. [Privacy](PRIVACY.md) covers the trade-offs.
