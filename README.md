# Vigla

A self-hosted flight recorder for browser and Node.js apps that sends plain-language incident alerts to your phone.

When a user reports a broken page, you often need to know what happened just before it failed. Vigla keeps a short trail of actions and failures, groups similar incidents and suggests a next step in English or Greek. A separate watchdog checks the reporting path.

**Version 1, free and open source (MIT).** It has run on a live site, [prosvasimo.eu](https://prosvasimo.eu), since December 2026. [Ελληνικά](README.el.md) · [Installation](docs/INSTALL.md) · [Build evidence and limits](docs/BUILD-REPORT.md)

<img src="docs/incident-page.png" alt="An incident page on a phone: the failed check, how sure the explanation is, the next step, and two buttons, I fixed it and Ignore this" width="320">

## Try it locally

From the repository root with Node.js 22.13 or later and npm, run the following command.

```sh
npm install && npm run build && npm run smoke
```

A failed check travels through a temporary collector to a local stand-in for ntfy. The test verifies the signed incident page. No phone or credentials are needed.

## Install

Use [the deployment guide](docs/INSTALL.md) to start the collector and connect an existing Alektor phone setup. The shortest Docker path for an already configured shell is below.

```sh
docker compose up -d --build --wait
docker compose exec collector vigla app create shop --origin https://shop.example.org --lang en
```

Load the [browser script](docs/INTEGRATION-browser.md) and paste the printed initialization line. The key on that line is public. Omit the origin for a [Node app](docs/INTEGRATION-node.md). Both recorders bundle the shared code and have no runtime package dependencies.

## Run the watchdog on your own always-on computer

Use a second computer that stays awake and online. Give its sign-in account or service independent access to your existing Bark or ntfy settings through a secret manager, or use a configured local `alektor`. Confirm delivery from the collector first. Use a private checkout with Node.js 22.13 or later, npm and authenticated SSH. Replace `collector-host` and `/srv/vigla` below. Run the entire enrollment pipeline once from the checkout root. It saves `.watch.json` privately without anyone copying a secret.

**Windows 11.** In Windows PowerShell, run each line after the previous one succeeds.

```powershell
npm.cmd ci
npm.cmd run build
ssh.exe -T -o BatchMode=yes collector-host 'cd /srv/vigla && docker compose exec -T collector vigla watchdog export --lang en' | node.exe apps\watchdog\dist\index.js install
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\apps\watchdog\sign-in.ps1
```

Sign out and back in. The Startup shortcut runs Node without a window. Check in PowerShell with `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*\apps\watchdog\dist\index.js*' } | Select-Object ProcessId`. To remove the shortcut, repeat the last command in the block with `-Remove` at the end, then sign out.

**Linux and macOS.** Build, enroll and run in the foreground.

```sh
npm ci && npm run build
ssh -T -o BatchMode=yes collector-host 'cd /srv/vigla && docker compose exec -T collector vigla watchdog export --lang en' | node apps/watchdog/dist/index.js install
./apps/watchdog/start.sh
```

For automatic startup, stop the foreground process with Ctrl+C and follow the [Linux systemd](docs/INSTALL.md#linux-with-systemd) or [macOS LaunchAgent](docs/INSTALL.md#macos-at-login) instructions.

**Check all platforms.** Run `docker compose exec collector vigla status` on the collector twice, just over five minutes apart. The watchdog heartbeat time should advance. The watchdog alerts directly after two failed rounds. The collector alerts after 15 minutes of silence. See the [complete setup and removal guide](docs/INSTALL.md#put-the-watchdog-on-a-second-machine).

## What to expect

- The recorder observes failures as they happen, including failed requests and uncaught errors. An incorrect result that raises no error needs an explicit `Vigla.check`.
- Explanations use rules. Each estimate has a confidence label. A problem with no matching rule gets an unknown cause.
- An alert links to the timeline, affected sessions, release information and technical details. Mark an issue fixed to hear if it returns, or mute it.
- Delivery can fail. The recorder drops data under load. A watchdog on another machine reduces the risk of silent failure. If both machines fail together, neither can warn you.

Read [Privacy](docs/PRIVACY.md) before connecting an app. [Architecture](docs/ARCHITECTURE.md) covers limits and test commands. See the [changelog](CHANGELOG.md) for scope.

Built by [Andreas Kariavoulas](https://akariavoulas.github.io/apps/), independent app developer. [MIT licence](LICENSE).
