# Vigla v1 build report

## Verified
- M4 fake ntfy, Bark and webhook bodies, delivery attempts, backoff, thresholds and summary.
- M3 issue lifecycle, duplicate event IDs and release grouping.
- M2 hostile requests, disk scan, retention, permissions and both rate gates.
- M1 core adversarial cases and byte cap.

- M0 install, strict compilation, empty runners and gzip gate in the provisioned checkout.

## Not verified

- Independent reviewer and coordinator checks remain outstanding.

## Deviations

- None at scaffold stage.

## Decisions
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
