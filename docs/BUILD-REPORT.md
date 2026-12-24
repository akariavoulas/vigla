# Vigla v1 build report

## Verified
- M9 source upload, app and release isolation, real minified demo frame and original filename in both mock alerts on all three engines.
- M8 T10 and T11, fake phone recovery, failed collector delivery and watchdog provisioning permissions.
- M7 bilingual matching for 27 rules, signed forms, expiry, escaping and axe WCAG A and AA checks at 360 px.
- M6 Linux Node 26 T8 crash, rejection and handled exception subprocess comparisons, T9 heartbeat stop and restart, T12 Node and hostile inputs.
- M5 Linux Chromium 156, Firefox 162.0.1 and WebKit 27.2. T1–T7, T12 browser and extra XHR and storm checks.
- M4 fake ntfy, Bark and webhook bodies, delivery attempts, backoff, thresholds and summary.
- M3 issue lifecycle, duplicate event IDs and release grouping.
- M2 hostile requests, disk scan, retention, permissions and both rate gates.
- M1 core adversarial cases and byte cap.

- M0 install, strict compilation, empty runners and gzip gate in the provisioned checkout.

## Not verified
- Windows sign-in, actual cross-machine operation and extended five-minute scheduling. Linux tests use real HTTP and explicit rounds with a shortened clock.
- Physical phones, previous browser versions, installed Alektor and third-party services. The tests deliberately use local HTTP doubles.

- Independent reviewer and coordinator checks remain outstanding.

## Deviations
- Node reports fatal unhandled rejections through the monitor. A rejection consumed by an application rejection listener or nonfatal Node mode may be missed. Installing a rejection listener would change the default exit. Fatal delivery is best effort and needs permission to spawn the packaged helper.

- The recorder can prevent its own logs but cannot suppress native browser diagnostics for blocked requests. T4 dispatches captured ErrorEvents for 10,000 actual throws to avoid overwhelming the test runner with console traffic.

## Decisions
- Use node:module SourceMap on the collector. Keep basenames and mappings without source content, reject ambiguous duplicate basenames, and avoid following map URLs.
- Enroll watchdog over a pipe. Require a positive last delivery for each configured route. No channel or no delivery history fails the round. The authenticated canary has no issue or alert. Start 15-minute quiet monitoring at enrollment.
- Use observed values across retained events for browser, OS, release, page and session facts. Issue timestamps use collector time. Only authenticated, unexpired issue links can read or mutate a single issue.
- Use uncaughtExceptionMonitor and an unreferenced child carrying only a scrubbed packet on fatal exit. It expires after 2.5 seconds, without keeping the host running. Beat expiry uses collector time, two intervals and 60 s grace.
- Use a 3 s local page-load ceiling. Check counters, forms, uncaught errors and unexpected console messages, excluding native network or CSP diagnostics. Inspect bounded structures, not process RSS. On hide use beacon only for cross-origin pages explicitly declaring no-referrer, otherwise credentialless keepalive fetch.
- Use Alektor info payloads including actions and Bark UUID. Count a fan-out as one alert. Queue one overflow summary for the next available hourly slot, preserving the six-alert ceiling.
- Built-in node:sqlite works on 26 without native addon builds. Use a single WAL writer and bound requests. Keys select the platform, origins must match exactly. Restrict messages to diagnostic words because scrubbing cannot recognize arbitrary names.

- Node 26.x (active LTS Lithium). The image defaults to 24.22.3. I installed 26.15.1 locally with `npm install --prefix .runtime --cache .npm-cache node@26.15.1 --no-audit --no-fund`. Commands below use `export PATH="$PWD/.runtime/node_modules/.bin:$PATH" PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers"`. The local npm cache avoids writes to the sandbox's read-only home.
- Keep the existing MIT licence. Bundle shared code into each recorder with esbuild. No runtime packages are needed.

## Runs

The full command **suite** below means `npm run build && npm test && npm run e2e && npm run size`. Counts refer to final runs at each checkpoint. Empty Playwright printed no counts.

### M0 — Set up strict workspaces and test commands

`npm install` then suite. Unit 0 passed, 0 failed. Empty Playwright exited 0. Placeholder module 20 B gzip. No functional tests yet.

### M1 — Validate, scrub and group versioned events

Wrote tests before implementation (`npm test` initially 0 passed, 1 failed, missing exports). Suite 21 passed, 0 failed. Empty Playwright, 20 B placeholder. Deliberately discard free prose outside diagnostic terms and non-ASCII data. See Decisions. No transport yet.

### M2 — Add protected ingest, SQLite retention and local administration

Suite 25 passed, 0 failed. Empty Playwright, 20 B placeholder. First run 24/1 because a synthetic email reused the configured origin. Separated the fixtures. Added health, heartbeat ingestion, app management, status and link signing. Test alerts and map commands follow their implementations.

### M3 — Track issue transitions and durable alert triggers

Suite 26 passed, 0 failed. Empty Playwright, 20 B placeholder. Transactional grouping, regression state, mute, counts and issue expiry. Transport follows in M4.

### M4 — Deliver alerts through phone, command and webhook channels

Suite 29 passed, 0 failed. Empty Playwright, 20 B placeholder. Inspected `akariavoulas/alektor/bin/alerts.cjs` via GitHub. Added persistent delivery jobs, six attempts per channel, test command and no-shell local invocation. No live phones or installed Alektor exercised. Plain explanations follow in M7.

### M5 — Isolate browser capture and test the demo under failure

Suite 29 passed, 0 failed. Playwright 45 passed, gzip 5900 B. First browser run 37 passed, 2 failed on T2. Reschedule if jitter wakes a timer early, wait for the observed retry and test a separate unique storm. Added demo classifications for T1, full catalogue due M7. Both test and production bundles exercised. Rebuilt and repeated unit and size checks after packaging declarations.

Browser setup for all subsequent runs used `npx playwright install firefox webkit` plus system Chromium. No sudo here. Unpacked missing Debian libraries locally in ignored .runtime from the signed trixie index (sqv and SHA256 checked), linked .so files into WebKit WPE sys/lib since its wrapper resets the library path. Set `export LD_LIBRARY_PATH="$PWD/.runtime/libs/usr/lib/x86_64-linux-gnu" PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1` because ldconfig cannot see the user-local files. Ran `HOME="$PWD/.runtime" TMPDIR="$PWD/.runtime" npm run e2e` with the execution sandbox exception for Firefox (read-only /proc/self/uid_map). On a regular host use Playwright install with dependencies. No browser security sandbox disabled by the tests.

### M6 — Observe Node failures and detect missing heartbeats

`npm run build`, `npm test` 36 passed, 0 failed, `npm run size` 5900 B, `npm run e2e` 45 passed. Node crash delivery, opt-in disk queue and heartbeat checks with accelerated collector clock. Cross-platform delivery and disk recovery not yet verified.

### M7 — Explain incidents in two languages and protect incident pages

`npm run build`, `npm test` 65 passed, 0 failed. `npm run size` 5900 B. `npm run e2e` 48 passed. After restricting CSS with a nonce, repeated unit/size unchanged and `npm run e2e -- -g "incident mobile"` 3 passed. Axe is injected with CSP bypass in the scan, escaping and response policy are separately asserted. This is not manual WCAG certification.

### M8 — Check the collector and watchdog in both directions

`npm run build`, `node --test tests/watchdog.test.mjs` 3 passed, 0 failed. `npm test` 68 passed, 0 failed, then 69 passed, 0 failed after adding pipe provisioning. `npm run e2e` 48 passed. `npm run size` 5900 B. `sh -n apps/watchdog/start.sh` exit 0. No Windows host available.

### M9 — Map minified browser frames before grouping and alerting

`npm run e2e -- -g minified` initially 2 passed, 1 failed. WebKit emitted an anonymous frame starting with @. Fixed the parser. `npm run build`, `npm test` 70 passed, 0 failed. `npm run size` 5905 B. `npm run e2e` 51 passed. Original function names require name metadata in the map.
