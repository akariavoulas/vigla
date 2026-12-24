# Northwind Candles (demo store)

## Verified

- `npm install` added 17 packages in 2s. npm warned that the esbuild postinstall script was not covered by `allowScripts`. The build ran successfully without changing that policy.
- `npm run build` exited 0 on Node 24.22.3 and npm 11.19.1. The existing `examples/*` workspace pattern picks up `@vigla/demo-shop`. TypeScript and esbuild produce `checkout.js`, and the build copies the HTML and CSS into `examples/demo-shop/dist`.
- `npm test` printed 117 tests, 0 suites, 117 pass, 0 fail, 0 cancelled, 0 skipped and 0 todo in 15741.76007 ms.
- The initial focused run of `npm run e2e -- e2e/demo-shop.spec.mjs` printed 15 passed (13.7s). I then added a mobile quantity indicator and extended the axe check to the empty cart.
- The final `npm run e2e` printed 108 passed (1.7m) using 3 workers. All 36 tests passed in each of Chromium, Firefox and WebKit, including 5 shop tests per engine. No test failed or was skipped.
- Normal checkout sent no events. The checkout fault sent one `error` with a top in-app frame of `applyDiscount` in `/checkout.js`, both click names in order and a visible alert. The cart still accepted additions and removals. The payment fault sent one `http` event with status 503. Blocking the recorder script still allowed a successful order.
- axe reported zero WCAG 2.1 A/AA violations for the empty cart at 320×640 and the error state at 320×640, 1080×1920 and 1920×1080 in each engine. Both video sizes fit the full page with one item and the error banner. I also inspected Chromium screenshots at both sizes.
- A separate Chromium touch check with no key added all four products, checked the $100 total and completed checkout. axe found no violations with the full cart or confirmation at 390×844. The full cart had no horizontal overflow across 14 widths from 320 to 1920 pixels.
- A Chromium smoke check started `DEMO_BREAK=checkout npm run demo:shop` on `127.0.0.1:4174` with a local collector and a generated ingest key passed through the environment. The bare URL triggered the intended TypeError on checkout. The payment query selected the 503 instead. After shutting down the collector, adding another candle still updated the total. All observed requests stayed on loopback.
- `npm run size` printed `7737 bytes gzip`, below the recorder budget of 8192 bytes.

## Not verified

- Physical phones, screen readers and a full manual WCAG 2.1 AA audit were outside the available browser checks. Automated checks and keyboard exercises cover only part of conformance.
- No live deployment, production collector or real notification service was used. The production environment label is part of the demo.

## Deviations

- The button reads `Add to cart`. The recorded name is `Add-to-cart` because the current privacy filter replaces multiword click names with `~`. `Checkout` survives unchanged. The example uses fixed names that pass both rounds of scrubbing. No recorder or collector changes were made.
- The task specifies an English-only example, branch `codex/demo-shop` from `main` at `bb53657`, and this dedicated report. These supersede the general bilingual and v1 milestone conventions for this example.

## Test environment

The Playwright configuration used system Chromium 156.0.8078.79. I ran `npx playwright install firefox` and `npx playwright install webkit` with the browser cache in `.browsers`. Firefox 162.0.1 could not create a content process inside the command sandbox, so the browser runs used the approved execution environment outside it. WebKit 27.2 needed local Debian libraries. I linked them into its local bundle and used `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1` because the host library cache does not include them. All three engines launched and ran the tests. These setup changes are local to the workspace.

## Decisions

- **R1** The host installs its controls independently of recorder initialization. It displays the alert before the intentional synchronous property read in `applyDiscount`. The browser reports the exception naturally. A failed payment uses the response status and leaves the cart intact.
- **R2** Product quantities stay in memory. A bodyless same-origin POST simulates payment. Only the fixed payment fault flag can be sent to that endpoint. The page uses a no-referrer policy, inline SVG and system fonts.
- **R3** The server takes the configured collector endpoint and public ingest key from `VIGLA_URL` and `VIGLA_KEY`. Tests generate a temporary key for each local origin. The shop also works without a key.
- **R4** The cart has four reusable rows. Checkout is disabled while a payment is pending. The example adds no retries, manual capture calls or persistent queue.
- **R5** Tests inspect outgoing events and the local collector's stored rows. They use the production recorder with release `shop-1.4.2`. A specific `?break=payment` overrides the server's checkout fault so a single click demonstrates one failure.
