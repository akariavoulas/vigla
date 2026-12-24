# Vigla v1 build report

## Verified
- M1 core adversarial cases and byte cap.

- M0 install, strict compilation, empty runners and gzip gate in the provisioned checkout.

## Not verified

- Independent reviewer and coordinator checks remain outstanding.

## Deviations

- None at scaffold stage.

## Decisions

- Node 26.x (active LTS Lithium). The image defaults to 24.22.3. I installed 26.15.1 locally with `npm install --prefix .runtime --cache .npm-cache node@26.15.1 --no-audit --no-fund`. Commands below use `export PATH="$PWD/.runtime/node_modules/.bin:$PATH" PLAYWRIGHT_BROWSERS_PATH="$PWD/.browsers"`. The local npm cache avoids writes to the sandbox's read-only home.
- Keep the existing MIT licence. Bundle shared code into each recorder with esbuild. No runtime packages are needed.

## Runs

The full command **suite** below means `npm run build && npm test && npm run e2e && npm run size`. Counts refer to final runs at each checkpoint. Empty Playwright printed no counts.

### M0 — Set up strict workspaces and test commands

`npm install` then suite. Unit 0 passed, 0 failed. Empty Playwright exited 0. Placeholder module 20 B gzip. No functional tests yet.

### M1 — Validate, scrub and group versioned events

Wrote tests before implementation (`npm test` initially 0 passed, 1 failed, missing exports). Suite 21 passed, 0 failed. Empty Playwright, 20 B placeholder. Deliberately discard free prose outside diagnostic terms and non-ASCII data. See Decisions. No transport yet.
