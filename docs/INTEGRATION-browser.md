# Browser recorder

Run `npm install && npm run build` in the checkout. The recorder needs a secure context (HTTPS or localhost). Use a dedicated collector origin without cookies or redirects. Allow it in your page's CSP `connect-src`.

1. Create a browser app with `docker compose exec collector vigla app create shop --origin https://shop.example.org --lang en`. Use the actual origin. Make sure VIGLA_URL was set when the container started.
2. Serve `packages/browser/dist/recorder.js` from your own site. Load it before your application, for instance with `<script src="/recorder.js" defer></script>` followed by your deferred app script. Alternatively install the built local package in your app with `npm install /path/to/vigla/packages/browser` and use `import * as Vigla from '@vigla/browser'`.
3. Paste the one printed `Vigla.init(...)` line in the app entry point. Set release to a short build identifier and env to the deployment name. Use static technical labels. An optional route name does not replace the page path. Avoid paths and element IDs containing personal data.

Window errors, rejected promises, failed image/script/style loads, network failures and 5xx responses are automatic. A console error adds only a marker. A click records tag, ID, role and optional `data-vigla-name`. Use a fixed label like `checkout`. Avoid dynamic IDs.

```js
Vigla.check("CartTotal", () => displayedTotal === expectedTotal)
```

The label may contain spaces and Greek letters. It is what the alert shows, so make it fixed text without personal data. A false return, exception or rejected promise reports a failed check. Call `Vigla.capture(error)` for a handled error or `Vigla.disable()` to stop this session. Initialization is once per page. The default queue is memory-only. With `persist: true`, scrubbed unsent payloads can remain in an app-specific IndexedDB database across visits. Replays use a new session. Shared devices and multiple tabs can expose or overwrite pending records. See [Privacy](PRIVACY.md).

The recorder calls the original fetch for its own requests. It uses a simple text POST and omits credentials and referrers. When the page is left, one last request of at most 12 kB uses keepalive fetch. Ordinary requests do not, because the browser gives a page 64 kB of keepalive data in all and your own beacons need it. A request that your code cancels, or that is cut because the visitor leaves, is not reported. Blocked requests may produce native browser diagnostics. No result or delivery guarantee should be assumed when an API is unavailable.

## Map a minified release

Generate version 3 maps next to the bundles in a private build directory. Use unique bundle basenames. Mount that directory read-only into a temporary CLI container. Run the command from the Compose project.

```sh
docker compose run --rm --no-deps -v "$PWD/build:/maps:ro" collector vigla sourcemaps upload --app shop --release r42 /maps
```

Upload the file names as they are served, hashes included. Use the same release in init. With only one browser app, `--app` is optional. Upload before events arrive. Existing rows are not remapped. The collector matches bundle basenames and keeps file basenames, mappings and symbol names without embedded source text. Without a usable map the alert reports an unreadable location.

## Demo

Start a local collector with `VIGLA_URL=http://127.0.0.1:3000`. After building the workspaces, run these commands from another terminal with the same data directory. The public ingest key travels through the pipeline.

```sh
export VIGLA_URL=http://127.0.0.1:3000
export VIGLA_KEY=$(node apps/collector/dist/index.js app create demo --origin http://127.0.0.1:4173 | node -e 'const s=require("fs").readFileSync(0,"utf8").trim();process.stdout.write(JSON.parse(s.slice(11,-1)).key)')
npm run demo
```

Open http://127.0.0.1:4173 in a browser. Each break button exercises a different failure. Check the counter and submit the form using invented data. Start with a new app name if demo already exists.

## The developer's own error message (off by default)

By default only words from a fixed technical list leave the device, so an error such as "Invoice total mismatch" arrives without its sentence. To receive the sentence for one app, switch it on in two places: pass `messages: true` to `Vigla.init`, and run `vigla app messages-on <app>` on the collector (`messages-off` switches it back). Both are needed. With either one off, only the fixed words are kept.

With messages on, the same patterns are still removed (e-mail addresses, phone and account numbers, tokens, addresses, home folders), letters of any language stay, and quoted text stays only when it looks like a name from the code. A personal name written as plain words in an error message cannot be recognized and will pass. Switch messages on only for an app whose error messages you wrote yourself and that do not include what users type, say or upload.
