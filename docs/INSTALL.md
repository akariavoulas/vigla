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

Set `VIGLA_TZ` to an IANA zone such as `Europe/Athens` before the first start or upgrade. It initializes existing apps once and new apps on creation. The default is UTC. An invalid environment setting logs a warning and uses UTC. Change one app later with the command below. An unknown zone is rejected. Alerts and the incident page without JavaScript use that app's zone. With JavaScript the page shows the viewer's time and zone.

```sh
docker compose exec collector vigla app tz shop Europe/Athens
docker compose exec collector vigla app list
docker compose exec collector vigla app off shop
docker compose exec collector vigla app on shop
docker compose exec collector vigla status
docker compose exec collector vigla link ISSUE_ID
```

Use an ID from status. Links allow reading and changing just that issue for 24 hours. Treat them as private. Off takes effect at the next successful exchange. Turning an app back on requires a new recorder session. Status includes recent issues, heartbeats and delivery results.

### Turn recording on or off from your phone

Set `VIGLA_LANG=el` for the Greek switch, or leave it unset for English. Recreate the collector after changing its environment. Verify that **every** configured destination, including webhooks and local Alektor, is private and trusted to control **all** apps. Use HTTPS and keep query strings out of proxy logs.

Send the link directly to your phone. This example allows up to 180 days between visits.

```sh
docker compose exec collector vigla switch send --days 180
```

Open the notification in your phone’s browser. Choose **Add to Home Screen** from the Share or browser menu. Tap the shortcut to see all apps, then tap the button beside one app to change its state. Leave the watchdog on to keep the collector checks working.

**When to open it.** Both `vigla switch send` and `vigla switch link` accept `--days N` from 1 through 365 whole days. The default is **1 day**. Each day is 24 hours. Open the link before the deadline in the notification. Every successful page load or button submission starts a fresh interval on the same URL. Opening the page alone never changes recording. The page shows the current deadline and the final limit in the owner’s `VIGLA_TZ` (default UTC). A shortcut that just brings an old tab to the front needs a refresh to reach the server.

For example, open a new 180-day link on day 170 and it works until day 350. Open it again on day 340 and the deadline moves to day 520. An unused link stops working on day 180. The signed `expires` in the URL stays fixed at the first deadline. Use the date on the page after opening it.

**Final limit.** Set `VIGLA_SWITCH_MAX_DAYS` to a positive whole number of days from creation on both the collector and CLI. The default is **1095 days**. An invalid setting logs a warning and falls back to 1095. A shorter limit can cut an interval short. Increasing the limit later applies to new links only. Once a link expires, it returns 404. Send a new one and replace the shortcut.

**Status page.** `/status` is the plain page that a watchdog notice opens. Set `VIGLA_ACCESSIBILITY_URL` to the https address of your accessibility statement to show a link to it there.

**Upgrading an existing shortcut.** Keep the same URL and data volume. Open it before the original signed deadline. The old format recorded only that deadline, so the exact issue date and original duration are unavailable. Vigla uses the time left when the database first upgrades, rounded up to whole days, for future renewals. A 180-day link upgraded during its first 24 hours keeps a 180-day interval. After ten full days it gets 170 days. This avoids silently making a short link last longer between visits. For safety, the final limit counts from the earliest possible issue date, 365 days before the signed deadline. That can end older links early, even before the first deadline if the limit is below 365 days. Check the dates on the page. To choose a different interval, revoke and send a fresh link.

**Choose the shortest useful interval.** This URL is a bearer capability. Anyone holding it can see app names and recording states, turn recording on or off for any app, and keep the link alive by opening it until the final limit or revocation. Even a notification preview that fetches the page can renew it. The link cannot read recorded data, incidents or alert history. Protect the phone, synced shortcuts and all alert destinations. Reserve `switch link` for private automation because it prints the URL to standard output. Keep it out of screens, logs and chat. The collector stores a SHA-256 digest and timing information for each link. It never saves the URL or signature in the switch table.

If a device is lost or the URL is shared, revoke all switch links immediately on the collector.

```sh
docker compose exec collector vigla switch revoke
```

Revocation clears the link table and blocks changes from already open pages. It leaves incident links and current app states unchanged. Review those states, then send a new link and replace the old shortcut. Deleting a shortcut alone does not revoke the link.

### Storage and local operation

The container runs as UID 1000. Keep the named volume mounted at `/data` and accessible only to the service. Back it up consistently with SQLite, including the signing material. To take a file snapshot, stop the collector first. Restart with `docker compose up -d`. Avoid deleting the volume. Event and issue retention default to 30 and 180 days. Set positive `VIGLA_EVENT_DAYS` and `VIGLA_ISSUE_DAYS` if needed. Each app also has a ceiling of 20,000 events and 5,000 issues, `VIGLA_MAX_EVENTS` and `VIGLA_MAX_ISSUES`.

For a local installation outside Docker use `node apps/collector/dist/index.js serve` after the npm build. Run `node apps/collector/dist/index.js` followed by the same CLI arguments in another terminal. It listens on all interfaces on PORT (default 3000). Restrict network access. Set VIGLA_DATA to a dedicated directory, since the collector sets its permissions to 0700. The default is .data.

## Put the watchdog on a second machine

Use your own always-on computer **separate from the collector**. Keep it awake and online. The watchdog in `apps/watchdog` runs immediately and every five minutes. It probes health, sends and reads back a test event, checks the last channel results and sends a heartbeat. Two failed rounds trigger a direct alert. The collector reports 15 minutes of watchdog silence. A shared phone outage or failure of both computers can still leave you without a warning.

### Prepare once

1. Confirm a successful delivery on every configured collector channel first. The collector needs a public HTTPS `VIGLA_URL` reachable from the second computer.
2. On the second computer install a supported Node.js LTS with npm (minimum 22.13), Git and the OpenSSH client. On Windows 11 the client is under **Settings → System → Optional features** if missing. Use a private, local checkout of the same version under your account, outside shared or synced folders. The Linux and macOS examples use `$HOME/vigla`. On Windows use a private NTFS folder under your profile with access restricted to your account before enrollment.
3. Give this computer its **own** working Bark or ntfy settings through your existing account or secret manager, or install an already configured local `alektor` on PATH. The watchdog ignores webhooks. Sign-in programs and services need this access even when no terminal is open. Shell-only variables may disappear at sign-in. Never put credentials in the launcher, unit or plist.
4. Use an existing authenticated SSH connection with a trusted host key and agent. In the commands replace `collector-host` and `/srv/vigla` with the host and Compose directory. The SSH account needs permission to run Compose. Run the entire pipeline from the **second computer's checkout root**. Keep the export connected directly to the installer. Never display, copy or log it. Use `--lang el` for Greek watchdog alerts.

### Windows 11 at sign-in

Open Windows PowerShell in the checkout. The explicit `.cmd` and `.exe` names work with the built-in shell. Run each line only if the previous one succeeded.

```powershell
node.exe --version
npm.cmd ci
npm.cmd run build
ssh.exe -T -o BatchMode=yes collector-host 'cd /srv/vigla && docker compose exec -T collector vigla watchdog export --lang en' | node.exe apps\watchdog\dist\index.js install
if ($LASTEXITCODE -ne 0) { throw 'Watchdog enrollment failed' }
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\apps\watchdog\sign-in.ps1
```

The installer creates `.watch.json` once. The sign-in script adds `ViglaWatch.lnk` in your own Startup folder. Windows Script Host runs Node hidden, including when paths contain spaces. This requires Windows Script Host with JScript enabled. The shortcut stores only paths. Re-run the sign-in script after moving the checkout or changing the Node path. Sign out and back in once. Stay signed in while monitoring.

Check for one process in PowerShell, then confirm the heartbeat as described below.

```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like '*\apps\watchdog\dist\index.js*' } |
  Select-Object ProcessId, Name
```

If absent, check **Task Manager → Startup apps** and run `node.exe apps\watchdog\dist\index.js` in the checkout to see setup errors. Stop this foreground copy with Ctrl+C. To remove automatic startup, run the following and sign out to stop the existing process. This also removes the older `ViglaWatch.vbs` launcher. It leaves the private enrollment file in place.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\apps\watchdog\sign-in.ps1 -Remove
```

### Linux and macOS enrollment

Check `node --version` first. Some Debian releases ship an older Node. Install a supported version with npm before building.

```sh
cd "$HOME/vigla"
npm ci && npm run build
ssh -T -o BatchMode=yes collector-host 'cd /srv/vigla && docker compose exec -T collector vigla watchdog export --lang en' | node apps/watchdog/dist/index.js install
./apps/watchdog/start.sh
```

The installer creates `.watch.json` once with mode 0600. A second install refuses to overwrite it. A healthy foreground process is normally silent. Verify the heartbeat, then press Ctrl+C before enabling one of the following options. Check `command -v node` and, if used, `command -v alektor`. Adjust the PATH examples to include their directories.

### Linux with systemd

For a user service on Debian, run the following as the monitoring account. If it must keep running after logout and start at boot, enable lingering for that account with `loginctl enable-linger "$USER"` where permitted.

```sh
mkdir -p "$HOME/.config/systemd/user"
cat > "$HOME/.config/systemd/user/vigla-watch.service" <<'UNIT'
[Unit]
Description=Vigla watchdog

[Service]
Environment=PATH=/usr/local/bin:/usr/bin:/bin
ExecStart="%h/vigla/apps/watchdog/start.sh"
Restart=on-failure
RestartSec=30

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now vigla-watch.service
systemctl --user status vigla-watch.service
```

Check recent output with `journalctl --user -u vigla-watch.service -n 20`. Stop and disable with `systemctl --user disable --now vigla-watch.service`. If you enabled lingering only for this service, restore its previous setting.

### macOS at login

For a signed-in account on macOS, use a LaunchAgent. The example uses an absolute path and supports both common Homebrew directories. Keep the account logged in.

```sh
mkdir -p "$HOME/Library/LaunchAgents"
plist="$HOME/Library/LaunchAgents/org.vigla.watch.plist"
cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>Label</key><string>org.vigla.watch</string>
  <key>ProgramArguments</key><array><string>$HOME/vigla/apps/watchdog/start.sh</string></array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
</dict></plist>
PLIST
plutil -lint "$plist" && launchctl bootstrap "gui/$(id -u)" "$plist"
launchctl print "gui/$(id -u)/org.vigla.watch"
```

To stop and remove, run `launchctl bootout "gui/$(id -u)/org.vigla.watch"` and move `org.vigla.watch.plist` out of `~/Library/LaunchAgents`.

### Verify ongoing checks

On the collector host run `docker compose exec collector vigla status` twice, a little over five minutes apart. The `watchdog` heartbeat's `at` value must advance and `quiet` should be 0. Enrollment itself creates an initial row. A changing heartbeat proves contact, while a failed canary or phone channel can still trigger a separate alert. When retiring this monitor permanently, expect a quiet alert unless you intentionally disable the `watchdog` entry. Remove the private enrollment file from a retired computer. Removing the launcher alone does not revoke enrollment.
