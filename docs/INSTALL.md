# Install from this private checkout

Use a Linux machine with Docker Engine and Compose v2, or Node.js 22.13 or later with npm (26 is what the image uses). Run commands at the repository root. No registry package or release is required.

## First alert on one machine

This command installs dependencies, builds every workspace, starts a temporary collector and checks the first alert.

```sh
npm install && npm run build && npm run smoke
```

With only Docker and Compose, use the equivalent check.

```sh
docker compose build collector
docker compose run --rm --no-deps collector node first-alert.mjs ./index.mjs ./recorder.mjs
```

Expect “Local test alert received” and “Check failed”. The test creates a disposable app with the CLI, runs the Node recorder, sends to a local fake ntfy receiver and follows the signed link. It leaves no monitoring process behind. This confirms local delivery only.

## Connect a real phone

1. Use a shell or deployment environment where the existing Alektor cloud integration already supplies the phone settings. Have the service manager or secret manager inject them into Compose. Do not paste credentials into files, commands or app code. If there is no phone integration yet, keep using the local check until a destination is provisioned.
2. Point a DNS name you control at the host. Run a reverse proxy on that host. For example, put the following in a Caddyfile with your real domain. Caddy can provision HTTPS automatically when ports 80 and 443 are reachable. Keep access logging off for these routes. URLs contain signed capabilities. Keep the collector origin separate from app cookies.

```caddyfile
incidents.example.org {
    reverse_proxy 127.0.0.1:3000
}
```

3. Set the public HTTPS origin without a trailing slash. Set the app origin to the exact browser origin, including its non-default port if any. The published Docker port binds only to loopback. Keep the public URL and proxy consistent.

```sh
export VIGLA_URL=https://incidents.example.org
export VIGLA_TRUST_PROXY=1
docker compose up -d --build --wait
curl -fsS http://127.0.0.1:3000/health
docker compose exec collector vigla app create shop --origin https://shop.example.org --lang en
docker compose exec collector vigla test shop
docker compose exec collector vigla status
```

`VIGLA_TRUST_PROXY=1` counts requests per visitor by the address the proxy reports. Set it only when the proxy is the single way in. Without it one visitor can use up the limit of all.

The test is queued. Check status again after a few seconds. A delivery row with `ok=1` means the channel accepted the alert. Confirm arrival on the phone and open the link. If the test command fails, check that the running service received a channel configuration. If delivery fails, verify network access and status. Recreate the service after changing environment settings. The target under normal conditions is ten seconds. An accepted request does not guarantee phone delivery.

4. Put the printed initialization line after loading the [browser script](INTEGRATION-browser.md). Use a separate [Node key](INTEGRATION-node.md) for each server. Choose `--lang el` for Greek. Use `--origin https://one.example.org,https://two.example.org` for multiple origins without spaces. A public key can be abused. Do not use it to authenticate users.

The collector reads `ALEKTOR_TOPIC`, `ALEKTOR_SERVER`, `ALEKTOR_BARK_KEY`, `ALEKTOR_BARK_SERVER` and `ALEKTOR_PHONE`. The corresponding `VIGLA_` names take precedence. With a Bark key it uses Bark unless the phone is `android`. Set `both` for Bark and ntfy together. Default servers are api.day.app and ntfy.sh. Set your own servers for self-hosted delivery. A configured `VIGLA_WEBHOOK` receives JSON containing title, message and click URL. A local installation can also invoke an executable `alektor` on PATH. The image does not include that executable. Enable only destinations trusted with incident links.

## Administration

```sh
docker compose exec collector vigla app list
docker compose exec collector vigla app off shop
docker compose exec collector vigla app on shop
docker compose exec collector vigla status
docker compose exec collector vigla link ISSUE_ID
```

Use an ID from status. Links allow reading and changing just that issue for 24 hours. Treat them as private. Off takes effect at the next successful exchange. Turning an app back on requires a new recorder session. Status includes recent issues, heartbeats and delivery results. No HTTP admin API is exposed.

The container runs as UID 1000. Keep the named volume mounted at `/data` and accessible only to the service. Back it up consistently with SQLite, including the signing material. To take a file snapshot, stop the collector first. Restart with `docker compose up -d`. Avoid deleting the volume. Event and issue retention default to 30 and 180 days. Set positive `VIGLA_EVENT_DAYS` and `VIGLA_ISSUE_DAYS` if needed. Each app also has a ceiling of 20,000 events and 5,000 issues, `VIGLA_MAX_EVENTS` and `VIGLA_MAX_ISSUES`.

For a local installation outside Docker use `node apps/collector/dist/index.js serve` after the npm build. Run `node apps/collector/dist/index.js` followed by the same CLI arguments in another terminal. It listens on all interfaces on PORT (default 3000). Restrict network access. Set VIGLA_DATA to a dedicated directory, since the collector sets its permissions to 0700. The default is .data.

## Put the watchdog on a second machine

First verify delivery on every configured channel. Use the same checkout with Node.js 22.13 or later on a separate always-on machine, with its own independently supplied phone configuration. Build there with `npm ci && npm run build`. From its repository root, pipe enrollment directly from the collector host using your existing authenticated SSH access. Replace the host and directory with your deployment values. Never redirect the pipeline to a terminal or a log.

```sh
ssh collector-host 'cd /srv/vigla && docker compose exec -T collector vigla watchdog export --lang en' | node apps/watchdog/dist/index.js install
./apps/watchdog/start.sh
```

The installer creates .watch.json once with mode 0600. The URL must be reachable from the second machine. On Linux supervise the script with the working directory set to this checkout and the phone environment injected. For Windows use PowerShell 7.4 or newer for the pipeline, a private user directory protected by Windows ACLs, then run `./apps/watchdog/sign-in.ps1` there once. The Startup launcher uses node.exe without a visible window. The signed-in account must have the delivery environment. Remove ViglaWatch.vbs from that account's Startup folder to uninstall the launcher.

The watchdog runs immediately and every five minutes. Two failed rounds trigger a direct alert. The collector reports a missing watchdog after 15 minutes. A missing or unsuccessful last channel result also fails the probe. If the collector and watchdog both stop at once, neither can warn you. A shared phone outage can also prevent delivery.
