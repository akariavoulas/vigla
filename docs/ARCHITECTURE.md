# How an incident travels

1. A recorder creates a version 1 event. The shared core scrubs it, normalizes variable message parts and fingerprints the technical name, type, top app files and functions. The collector includes its own app ID when grouping. Neither release nor source offsets split an issue.
2. Delivery is asynchronous. A text POST to /api/v1/ingest contains a public key and an events array. Heartbeats use /api/v1/heartbeat. The browser uses its captured fetch function so its own sends bypass its network wrapper. Ordinary sends time out after three seconds. The collector returns enabled, sample_rate and max_per_minute.
3. The collector checks the socket and app budgets, origin binding, structure and byte limits before the batch transaction. It rescrubs, maps eligible browser frames and deduplicates event IDs within an app. SQLite WAL stores the events, issues, signals, alert jobs, channel attempts and heartbeat state. Run one collector per volume. Keep that volume on local disk.
4. New issues, regressions, counts of 10, 100 and 1000, and heartbeat transitions generate signals. The worker polls every half second. It skips muted issues, caps each app at six notices per rolling hour and defers one count summary until space becomes available. Failed channel attempts retry up to five times at 10, 20, 40, 80 and 160 seconds. Failures are visible to the watchdog.
5. The rule catalogue selects what happened, an estimate and one action. Unknown is explicit. No network explainer is used. Phone links use HMAC-SHA-256 over issue and expiry. The server verifies the signature on GET and each POST, escapes content and serves a script-free page with a nonce for styling.
6. The watchdog probes health, posts a canary, authenticates the readback and checks the latest channel outcomes. Its own heartbeat runs independently of the probe result. A second machine and independent delivery configuration reduce shared failure modes. If both machines go down together, monitoring also stops.

## Limits

| Boundary | Limit |
| --- | --- |
| Event | 32 KiB serialized UTF-8, 500 message characters, 50 frames, 30 breadcrumbs of at most 200 characters |
| Recorder | 30 pending events, 20 per batch, 60,000 event bytes per send, 30 attempted events per rolling minute including retries |
| Repetition | Three records per fingerprint per session, up to 512 tracked fingerprints. Heartbeats are separate. |
| Capture work | Up to 60 guarded captures per second, bounded stack and input lengths. This is a work cap, not a hard real-time guarantee. |
| Retry | Exponential delay from one second with jitter, at most five minutes |
| Ingest | 240 requests per socket address and 1200 events per key per minute. A reverse proxy shares one address budget. Forwarded addresses are ignored. |
| Maps | Version 3, 8 MiB per uploaded file, at most ten frames and three bundle maps considered per event |

## Reproduce

From a clean checkout with Node 26 and npm, run the following. Browser installation can require system libraries. The test config falls back to system Chromium if the Playwright binary is absent.

```sh
npm install
npm run build
npm test
npx playwright install --with-deps chromium firefox webkit
npm run e2e
npm run size
npm run smoke
```

The build produces ES modules in each workspace's dist directory, a minified recorder.js for script tags and a fault-injection test.js used only by tests. Never ship test.js. The smoke check and test suites use local channel doubles. The browser tests exercise the demo site in three engines. T8 compares actual subprocess status and stderr. T9 and T11 advance the collector clock. T10 stops and restarts the HTTP listener. Read [the build report](BUILD-REPORT.md) for what was actually observed.
