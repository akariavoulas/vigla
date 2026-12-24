# How an incident travels

1. A recorder creates a version 1 event. The shared core scrubs it, normalizes variable message parts and fingerprints the technical name, type, top app files and functions. The collector includes its own app ID when grouping. A release does not split an issue. A source line does so only when no word of the message was recognized, because the place is then all that separates two failures. A failed request is grouped by its path with numbers removed, and a failed file by its path.
2. Delivery is asynchronous. A text POST to /api/v1/ingest contains a public key and an events array. Heartbeats use /api/v1/heartbeat. The browser uses its captured fetch function so its own sends bypass its network wrapper. Ordinary sends time out after three seconds. The collector returns enabled, sample_rate and max_per_minute.
3. The collector checks the socket and app budgets, origin binding, structure and byte limits before the batch transaction. It rescrubs, maps eligible browser frames and deduplicates event IDs within an app. SQLite WAL stores the events, issues, signals, alert jobs, channel attempts and heartbeat state. Run one collector per volume. Keep that volume on local disk.
4. New issues, regressions, counts of 10, 100 and 1000, and heartbeat transitions generate signals. The worker polls every half second. It skips muted issues, caps each app at six notices per rolling hour and defers one count summary until space becomes available. Failed channel attempts retry up to twelve times, from 10 seconds to one hour apart, for about four and a half hours in all. Failures are visible to the watchdog.
5. The rule catalogue selects what happened, an estimate and one action. Unknown is explicit. No network explainer is used. Phone links use HMAC-SHA-256 over issue and expiry. The server verifies the signature on GET and each POST, escapes content and uses a nonce for styling and a small local-time script. Incident times fall back to the app zone. The script-free phone switch signs the first deadline, interval and random ID under a separate HMAC purpose and revocable generation. SQLite stores only a digest and timing information for each link. A successful GET or POST renews the interval up to an absolute deadline. A POST sets one app's enabled flag through the same operation as the CLI. The generation check, renewal and any app change share a write transaction. See [renewal and migration](INSTALL.md#turn-recording-on-or-off-from-your-phone).
6. The watchdog probes health, posts a canary, authenticates the readback and checks the latest channel outcomes. Its own heartbeat runs independently of the probe result. A second machine and independent delivery configuration reduce shared failure modes. If both machines go down together, monitoring also stops.

## Limits

| Boundary | Limit |
| --- | --- |
| Event | 32 KiB serialized UTF-8, 500 message characters, 50 frames, 30 breadcrumbs of at most 200 characters |
| Recorder | 30 pending events of which at most one heartbeat, 20 per batch, 60,000 event bytes per send (12,000 when a page is left, 24,000 when a process ends), 30 attempted events per rolling minute including retries |
| Repetition | Three records per fingerprint per session, up to 512 tracked fingerprints. Heartbeats are separate. |
| Capture work | Up to 60 guarded captures per second, bounded stack and input lengths. This is a work cap, not a hard real-time guarantee. |
| Retry | Exponential delay from one second with jitter, at most five minutes |
| Ingest | 240 requests per socket address and 1200 events per key per minute. Behind a reverse proxy set `VIGLA_TRUST_PROXY=1`, which takes the visitor from the last `X-Forwarded-For` entry. Without it all visitors share one budget. |
| Phone switch | Per client per minute, at most 240 link checks and 60 authenticated requests. Form bodies are limited to 256 bytes. |
| Storage | 20,000 events and 5,000 issues per app (`VIGLA_MAX_EVENTS`, `VIGLA_MAX_ISSUES`), checked every minute. Heartbeats and canaries are kept for one hour. |
| Maps | Version 3, 8 MiB per uploaded file, at most ten frames and three bundle maps considered per event |

## Reproduce

From a clean checkout with Node.js 22.13 or later and npm, run the following. Browser installation can require system libraries. The test config falls back to system Chromium if the Playwright binary is absent.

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
