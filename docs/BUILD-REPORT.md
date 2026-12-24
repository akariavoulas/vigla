# Vigla v1 build report

## Verified

- **Switch renewal** — 139 Node tests passed, 0 failed, 0 skipped. Playwright printed 117 passed, 39 per engine, including mobile axe in English and Greek. Browser script 7,740 bytes gzip of 8,192. Tested the same saved URL across restarts, the first and rolling deadlines, absolute limits, immediate revocation, SQLite contents and fake notifications. Upgraded a disposable database and link made with the previous store from `f63a061`.

- **Configurable switch lifetime** — 130 Node tests passed, 0 failed, 0 skipped. Playwright printed 102 passed, 34 per engine. Browser script 7,740 bytes gzip. Checked both CLI commands, expiry across a local date boundary, immediate revocation, English and Greek notifications via local fakes, mobile expiry and Home Screen text, and axe checks.

- **Watchdog installation** — 128 Node tests passed, 0 failed, 0 skipped. Playwright printed 102 passed, 34 per engine. Browser script 7,740 bytes gzip. A clean tracked-file export built on Debian, passed the local first-alert smoke test and ran the six watchdog tests. Starting the executable shell script from another directory produced a heartbeat and a canary event. Verified private file permissions and refusal to overwrite.

- **Phone switch** — 126 Node tests passed, 0 failed, 0 skipped. Playwright printed 102 passed, 34 per engine. Browser script 7,740 bytes gzip. Checked both languages, 320 px layout, button dimensions, axe WCAG 2.1 A/AA tags, injection with CSP bypassed for the test, strict CSP with scripts disabled, T12 in the demo, token separation, invalid requests, rate limits, revocation and fake-phone fan-out.

- **Time and check names** — 121 Node tests passed, 0 failed, 0 skipped. Playwright printed 96 passed, 32 per engine. Browser script 7,740 bytes gzip of 8,192. Tested SQLite upgrade and reopen, CLI defaults and rejection, bilingual alerts across the Athens DST jump, redaction on both passes, HTML escaping, nonce enforcement, scripts off and on, and incident axe checks.

## Not verified

- No access to the owner's phone, saved link, database or production configuration. The renewal tests used generated keys, local services and simulated time. No physical shortcut launch, live push delivery, production migration, Docker deployment or multi-year run.

- Actual Home Screen installation and persistence on iOS or Android, physical notifications and elapsed months. Tests used a mock clock, local receivers and Linux browsers.

- This computer runs Debian 13 without a running user service manager. No native Windows 11 sign-in, PowerShell 5.1, COM, NTFS permissions, hidden console, macOS login, systemd activation, actual SSH host or five-minute wall-clock monitoring run. Local mocks and syntax checks do not establish those outcomes.

- No owner contact, real notification provider, production proxy, phone lock screen or real-device accessibility check. The fake phone accepted the messages locally.

- Physical phones, production data and delivery, Windows and macOS, other ICU versions and manual assistive technology testing. The browser checks use headless Linux engines and local HTTP receivers.

## Deviations

- **Legacy link timing** — the previous URL signed only its first deadline and generation. No record identifies its creation time or original number of days. After the first successful visit, an old link may therefore have a shorter interval and an earlier final limit than a new link. The migration preserves the signed first deadline subject to the safety limit. A limit below 365 days can cut even the first interval short.
- The renewal follow-up uses the requested `codex/switch-renew` from `main` at `f63a061`. No merge or release.

- The earlier configurable lifetime change required explicit opt-in for longer lifetimes. The switch lists app identifiers and states, so the guide distinguishes that visible information from recorded data, which the link cannot read.

- No additional change to the watchdog protocol. Windows startup now uses a per-user shortcut and Windows Script Host with JScript because VBScript is optional. A policy that disables Windows Script Host prevents this startup method.

- Section 7.1 originally kept administration on the CLI. The requested signed page exposes only app on/off. Delivery of an explicit switch request retries failed channels after 1 and 2 seconds in the command process so no administrative capability needs to be queued.

- The requested follow-up uses `codex/time-and-switch` from `main` at `bb53657` in place of the original v1 milestone branch. No merge or release.
- The Cloud machine lacked WebKit libraries and Firefox could not write its namespace map in the command sandbox. Used locally extracted Debian packages and ran Playwright outside that sandbox. No project dependency or browser test was removed.

## Decisions

- A new link signs its original deadline, whole 24-hour interval and random identifier under a separate versioned switch purpose. The ID keeps two links issued at the same instant independent. The switch table contains a SHA-256 hash of the signed relative URL, creation and last-use times, days and a final deadline. The server prunes expired rows at startup and daily. A lower maximum tightens existing deadlines. Raising it later cannot revive expired links.
- A successful GET updates only link activity. A successful POST updates the app and activity together. The transaction checks the generation and deadline after acquiring the write lock, including for a form already in flight. Revocation increments the generation and clears the table together. Failed requests, rate limits and delivery retries cannot extend access.
- For older links, round the time remaining **at database upgrade** up to whole days. This bounds the interval by the original whole-day lifetime without guessing that every old URL was issued for 180 days. Freeze that reference time across restarts. Apply the absolute maximum from the earliest possible issue time, 365 days before the signed deadline. A 180-day link upgraded in its first 24 hours keeps a 180-day interval, with the default final limit 910 days after actual issuance. The guide explains this conservative choice and the risk that anyone holding the link can renew access.
- **Earlier fixed lifetime, superseded by renewal.** Count each day as 24 elapsed hours from issuance. The signed deadline stays fixed across DST changes and repeated visits. Show that instant in the owner’s validated `VIGLA_TZ` (UTC by default), with an offset for the repeated hour. Keep the existing signature format so previous links keep their original deadlines. Longer validity increases the time a lost URL could be used.

- Resolve the checkout from each launcher's location to find the enrollment file at the root. Keep credentials out of launch arguments and service definitions. Windows `-Remove` deletes the startup entries only, preserving the enrollment. Verify that the heartbeat advances because enrollment alone creates the first row.

- Give the switch a separate HMAC message format, default 24-hour lifetime and SQLite generation. A CLI revoke invalidates old links in a running collector and the update checks that generation atomically. Use explicit on/off values to make repeated form submissions idempotent. Include the registered watchdog with a warning because the request covers every app.
- A separate in-memory gate bounds unsigned probes at 240 and valid requests at 60 per client per minute, or the smaller configured client limit for valid requests. A bad link always gets the unknown-path response. The form posts back to its own signed URL without embedding the token in HTML. Use `switch send` for people and reserve `switch link` output for private automation.

- Apply the validated `VIGLA_TZ` once at migration and app creation. Warn and fall back to UTC on a bad environment setting so alerting continues. Reject invalid CLI updates and fixed numeric offsets. Use the short English ICU zone label for both alert languages because Greek ICU can expand a short label to a long phrase. Format each instant separately.
- Escape the summary around its time element and use only fixed formatting options in the inline script. Check names pass through token detection before truncation, even when that hides a long identifier. Use only static technical labels.

## Follow-up runs

Debian 13, Node 24.22.3, npm 11.19.1. Each follow-up run includes `npm install`, `npm run build`, `npm test`, `npm run e2e` and `npm run size`. Installed the pinned engines with `PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers" npx playwright install chromium firefox webkit`. Used `apt-get download` and `dpkg-deb -x` for missing libraries in `.runtime`, linked them into the local WebKit bundle and set the following for browser runs. Playwright's system library check cannot see the private GLES library. All three engines actually ran.

```sh
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers" LD_LIBRARY_PATH="$PWD/.runtime/lib/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export HOME="$PWD/.runtime/home" TMPDIR="$PWD/.runtime/tmp" PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1
```

### 1. Time and check names

- `npm run build && node --test tests/{time,core}.test.mjs` before implementation printed 23 passed and 3 failed. After implementation it printed 26 passed and 0 failed. Added a stored check-name injection test and a UTC default assertion before the full Node run.
- Full run passed with 121 Node tests, 0 failed, 0 skipped, 96 Playwright tests passed in 60.0 s and 7,740 bytes gzip. npm warned about esbuild's install script. Compilation and bundling succeeded.

### 2. Phone switch

- `npm run build`, `node --test tests/switch.test.mjs` (5 passed, 0 failed) and `npm run e2e -- -g 'signed phone|switch resists'` (6 passed). Added the outer gate for signature verification before the full run.
- Full run passed with 126 Node tests, 0 failed, 0 skipped, 102 Playwright tests passed in 1.0m and 7,740 bytes gzip. Verified both fake Bark and ntfy, a failed channel followed by a successful retry, and no printed link on send.

### 3. Watchdog setup and launchers

- Updated both READMEs and the install guide for private SSH enrollment, independent phone settings, Windows sign-in and removal, systemd and launchd. Corrected the description of incident scripts and documented the new CLI and signed page.
- `sh -n apps/watchdog/start.sh` succeeded. `node --test tests/watchdog.test.mjs` printed 6 passed, 0 failed. `git checkout-index --all --prefix="$PWD/.runtime/clean/"`, then `cd .runtime/clean && npm ci && npm run build && npm run smoke && node --test tests/watchdog.test.mjs` produced a local alert and 6 passed, 0 failed.
- Extracted the documented unit and checked it with `systemd-analyze --user verify .runtime/vigla-watch.service` using a temporary home and runtime directory. Exit 0. Python `plistlib.loads` parsed the LaunchAgent and assertions on its path, label and startup settings passed. Checked relative links and code fences in all three guides.
- PowerShell 7.4.19 on Linux, `pwsh -NoLogo -NoProfile -File .runtime/verify-launcher.ps1` (temporary harness). The PowerShell parser accepted the script. With a temporary Startup directory and mocked Node lookup and COM shortcut, install, legacy migration, paths with spaces and removal passed. In PowerShell, `node apps/collector/dist/index.js watchdog export --lang el | node apps/watchdog/dist/index.js install` succeeded with disposable local data and watch paths. The Node suite tested JScript arguments and window style against a stub.
- Full run passed with 128 Node tests, 0 failed, 0 skipped, 102 Playwright tests passed in 1.1m and 7,740 bytes gzip.

### 4. Configurable switch lifetime

- Added `--days N` to `vigla switch send` and `vigla switch link`. Both accept 1 through 365, defaulting to 1. The notification and page give the local expiry and immediate revocation command. The page also explains the Home Screen shortcut in both languages.
- Before implementation, `npm install`, `npm run build` and `node --test tests/switch.test.mjs` yielded 3 passed and 4 failed. After implementation the focused suite printed 7 passed, 0 failed. With a mocked clock a 180-day link allowed GET and POST on day 100, expired at the exact deadline and returned 404 for both methods on day 181. A separate CLI process revoked a 365-day link, including a form authorized before revocation. Both commands rejected 0, 366, 1.5 and x. Missing, duplicate and unsupported flags were also tested.
- Full run with `npm install`, `npm run build`, `npm test`, `npm run e2e` and `npm run size` passed. Node printed 130 passed, 0 failed, 0 skipped. Playwright printed 102 passed in 1.3m. Size was 7,740 bytes gzip against the 8,192-byte limit.

### 5. Switch renewal

- `npm run build && node --test tests/switch.test.mjs` first printed 4 passed and 9 failed against the earlier implementation. The first implementation printed 12 passed and 1 failed. A send without channels created an unused row. Checking destinations before issuance fixed it. The next run printed 13 passed and 0 failed. With the migration, stricter-limit and post-renewal CLI tests added, the focused suite printed 16 passed, 0 failed, 0 skipped.
- `node .runtime/legacy-renew.mjs` ran a temporary local harness. It bundled `git show f63a061:apps/collector/store.ts` with esbuild, generated a generation-2 URL and database, upgraded eight hours after issuance and reused the same 180-day URL on days 170 and 340 across a restart. The app retained its state and revocation immediately rejected the link. No owner data was used.
- Mock-clock tests checked GET on day 170, POST on day 340 and expiry exactly on day 520. An unused link failed on day 181. Links opened every 100 days stopped at the 1095-day default and a 245-day limit. A 50-day limit cut short the first interval. Raising the maximum did not reopen expired links. The tests compared every stored field and searched the SQLite files for the URL, signature and signing key.
- `npm install` warned about esbuild's install script. `npm run build` succeeded. `npm test` printed 139 passed, 0 failed, 0 skipped. `npm run e2e` printed 117 passed in 1.1m. The earlier local browser environment and sandbox exception were used for all three engines. `npm run size` printed 7,740 bytes gzip. `npx prettier --check apps/collector/{index,store,switch}.ts tests/switch.test.mjs e2e/demo.spec.mjs` and `git diff --check` passed.

---

# Historical v1 report

The following results belong to the initial build and were not all repeated for this follow-up.

## Verified

- **Final snapshot on Linux** — 74 Node tests passed, 0 failed, 0 skipped. Playwright printed 60 passed, 20 each in Chromium, Firefox and WebKit. Browser script 6,111 bytes gzip against an 8,192-byte ceiling. See qualifications below.
- M10 clean tracked-file export, local first alert and incident link, opt-in queue recovery on both recorders, fake Alektor executable arguments, Docker image build with proxy CA, Compose health, UID, volume persistence and CLI off switch.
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

- A separate fresh physical machine, unmodified Docker build without the Cloud proxy CA, production HTTPS reverse proxy and actual time to a phone. Local smoke delivery uses a fake receiver. No store declarations, accessibility certification or deployment review performed.
- Edge, mobile Safari and embedded browsers were unavailable. Playwright WebKit on Linux is not an iPhone. No long-duration memory or load benchmark, quota-exhaustion exercise or exhaustive host compatibility proof.
- Windows sign-in, actual cross-machine operation and extended five-minute scheduling. Linux tests use real HTTP and explicit rounds with a shortened clock.
- Physical phones, previous browser versions, installed Alektor and third-party services. The tests deliberately use local HTTP doubles.
- Independent reviewer and coordinator checks remain outstanding.

## Deviations

- No live deployment or public package installation. Use a built local workspace or script, and supply previously provisioned phone settings through the environment. The first alert in the install check is local. No production service was contacted.
- Keep diagnostic words only. Arbitrary message prose and non-ASCII labels lose detail, so unrelated failures can group together. Scrubbing cannot identify arbitrary personal names in otherwise valid technical labels or path segments. Audit paths, filenames, IDs and labels before a trial. Keep beacon destinations free of cookies.
- Page-hide beacon is conditional to reduce disclosure. Network diagnostics from the browser itself are allowed in host checks. CPU work is capped by input size and event count, not a preemptive timer. Tests check recorder counters rather than total browser memory.
- The six-per-hour cap includes the overflow summary, which waits for a slot. Delivery may be duplicated if interrupted between provider acceptance and SQLite acknowledgement. Sessions and other cross-event facts reflect retained rows. Source mapping uses unique basenames and mapped symbol names when supplied.
- Node reports fatal unhandled rejections through the monitor. A rejection consumed by an application rejection listener or nonfatal Node mode may be missed. Installing a rejection listener would change the default exit. Fatal delivery is best effort and needs permission to spawn the packaged helper.
- The recorder can prevent its own logs but cannot suppress native browser diagnostics for blocked requests. T4 dispatches captured ErrorEvents for 10,000 actual throws to avoid overwhelming the test runner with console traffic.

## Decisions

- Prefer a local, disposable fake-phone smoke test over relying on an external account. Test the final tree without build products, keep the production image read-only outside its data volume, and let BuildKit mount an optional CA only during dependency installation.
- Opt-in persistence uses a private Node file or a separate browser database. Strip the session ID before writing, assign the new session on replay and retain event IDs to deduplicate. A hard exit can lose a write. Use one process per queue directory.
- Use one collector writer per volume. Signed links expire after 24 hours. Do not trust forwarded addresses. Behind a reverse proxy the in-memory address limit is shared. The watchdog name is reserved.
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

Browser setup for all subsequent runs used `npx playwright install firefox webkit` plus system Chromium. No sudo here. Unpacked missing Debian libraries locally in ignored .runtime from the signed trixie index (sqv and SHA256 checked), linked .so files into WebKit WPE sys/lib since its wrapper resets the library path. Set `export LD_LIBRARY_PATH="$PWD/.runtime/libs/usr/lib/x86_64-linux-gnu" PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1` because ldconfig cannot see the user-local files. Ran `HOME="$PWD/.runtime" TMPDIR="$PWD/.runtime" npm run e2e` with the execution sandbox exception for Firefox (read-only /proc/self/uid_map). On a regular host use Playwright install with dependencies. The test project uses Playwright’s default engine launch settings apart from the system Chromium path.

### M6 — Observe Node failures and detect missing heartbeats

`npm run build`, `npm test` 36 passed, 0 failed, `npm run size` 5900 B, `npm run e2e` 45 passed. Node crash delivery, opt-in disk queue and heartbeat checks with accelerated collector clock. Cross-platform delivery and disk recovery not yet verified.

### M7 — Explain incidents in two languages and protect incident pages

`npm run build`, `npm test` 65 passed, 0 failed. `npm run size` 5900 B. `npm run e2e` 48 passed. After restricting CSS with a nonce, repeated unit/size unchanged and `npm run e2e -- -g "incident mobile"` 3 passed. Axe is injected with CSP bypass in the scan, escaping and response policy are separately asserted. This is not manual WCAG certification.

### M8 — Check the collector and watchdog in both directions

`npm run build`, `node --test tests/watchdog.test.mjs` 3 passed, 0 failed. `npm test` 68 passed, 0 failed, then 69 passed, 0 failed after adding pipe provisioning. `npm run e2e` 48 passed. `npm run size` 5900 B. `sh -n apps/watchdog/start.sh` exit 0. No Windows host available.

### M9 — Map minified browser frames before grouping and alerting

`npm run e2e -- -g minified` initially 2 passed, 1 failed. WebKit emitted an anonymous frame starting with @. Fixed the parser. `npm run build`, `npm test` 70 passed, 0 failed. `npm run size` 5905 B. `npm run e2e` 51 passed. Original function names require name metadata in the map.

### M10 — Package the collector and document installation and limits

Added the Docker image, Compose, health check, installation smoke command, bilingual READMEs, reverse proxy and integration instructions, privacy and store guidance, architecture and changelog. Final hardening covered draining in-flight delivery on shutdown, removing session identifiers from persisted queues, replay, failure injection inside actual capture, browser API absence, failed host fetch and CLI status. The early focused browser run exposed a dispatch warning during fixture teardown. It did not recur after draining pending delivery before closing SQLite.

- `npm install`, `npm run build`, `npm run smoke`, `npm test`, `npm run size`. Before the additional performance regression test, 73 passed, 0 failed, 6117 B. `node --test tests/node.test.mjs` 8 passed, 0 failed. `npm run e2e -- -g "IndexedDB|unavailable APIs|fetch failure"` 9 passed. Full `npm run e2e` 60 passed.
- `node --test tests/core.test.mjs` exposed slow rescans on long unbroken fields. The new 60-field test took about 720 ms and failed its 250 ms budget. After replacing suffix scans with a single segment pass, 23 passed, 0 failed and this test took about 3.5 ms here. This is a regression check on one machine.
- Final `npm run build && npm run smoke && npm test`, then `npm run size` gave local alert receipt and a working signed page, 74 passed, 0 failed and 6111 B. Repeated from a clean Git index export with `git checkout-index --all --prefix="$PWD/.runtime/final/"` then `cd .runtime/final && npm install && npm run build && npm run smoke && npm test && npm run size`. Same results. With the M5 browser environment set from the repository root, `npm run e2e` from that export printed 60 passed in 30.9 s. No ignored build outputs were copied.
- `docker compose config --quiet` succeeded. The first `docker compose build collector` failed with SELF_SIGNED_CERT_IN_CHAIN at npm ci. Built with the managed proxy CA secret instead. Initial container smoke exposed unreadable copied script permissions. Specified COPY modes and repeated successfully. The Docker endpoint prefix for every command below was `env -u DOCKER_HOST -u DOCKER_CONTEXT -u DOCKER_TLS -u DOCKER_TLS_VERIFY -u DOCKER_CERT_PATH docker --host=unix:///var/run/docker.sock` in place of docker.

```sh
docker build --secret id=proxy_ca,src="$CODEX_PROXY_CERT" -t vigla-collector .
docker compose run --rm --no-deps collector node first-alert.mjs ./index.mjs ./recorder.mjs
export VIGLA_PORT=34731
docker compose up -d --no-build --wait --wait-timeout 60
curl -fsS http://127.0.0.1:34731/health
docker compose exec -T collector id
docker compose exec -T collector vigla app create review --origin http://127.0.0.1:4173 | grep -q '^Vigla.init('
docker compose exec -T collector vigla app list
docker compose exec -T collector stat -c '%a %n' /data/signing /data/events.sqlite
docker compose exec -T collector vigla app off review
docker compose exec -T collector vigla app list
docker compose down
```

The same sequence used smoke and verify as app names on earlier checks. Observed the local phone alert, healthy status, HTTP ok, UID 1000, both modes 600, previous app rows across restarts and enabled changing from 1 to 0. Removed only the newly created test volume with `docker volume rm vigla_events`. No package published, release created, visibility change or merge. Independent review remains pending.
