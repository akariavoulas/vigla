# Changelog

## Unreleased · switch renewal

- **Verified**
  - Successful visits and button submissions renew the same signed shortcut. The English and Greek page and notification show the current deadline, renewal interval and final limit in the owner’s zone. `VIGLA_SWITCH_MAX_DAYS` defaults to 1095 days from creation. Revocation clears all switch records immediately.
  - The build passed with 139 Node tests, 117 browser tests and 7,740 bytes gzip. Tests covered an unused 180-day URL, renewal across days 170 and 340, the absolute limit, revocation after renewal and storage of only the link digest and timing information. A disposable database and URL from `f63a061` survived upgrade and restart.
- **Not verified**
  - The owner's saved link, real phone notifications, production migration and years of elapsed time.
- **Deviations**
  - Older URLs signed only the first deadline. They renew for the days remaining at upgrade, rounded up. Their safety limit counts from the earliest possible issue date. [Review the migration and risks](docs/INSTALL.md#turn-recording-on-or-off-from-your-phone). Anyone holding a link can keep renewing it up to that limit unless it is revoked.

## Unreleased · switch link lifetime

- **Verified**
  - `vigla switch send` and `vigla switch link` accept `--days N` for 1 to 365 days, with a default of 1. The bilingual page and notification show the expiry in the owner’s zone and explain immediate revocation. The page includes a Home Screen tip.
  - The build passed with 130 Node tests, 102 browser tests and 7,740 bytes gzip. Tests covered a 180-day link on days 100 and 181, invalid values and revoking a 365-day link.
- **Not verified**
  - Physical phone delivery, Home Screen installation and real-time operation for months.
- **Deviations**
  - This earlier change kept the first deadline fixed. Renewal now applies after a successful visit. Review [the risk of longer access](docs/INSTALL.md#turn-recording-on-or-off-from-your-phone) before increasing the lifetime.

## Unreleased · watchdog setup

- **Verified**
  - English and Greek setup instructions, a clean Debian build and smoke test, private enrollment, startup from another directory and a local heartbeat. This build passed with 128 Node tests, 102 browser tests and 7,740 bytes gzip.
- **Not verified**
  - Native Windows 11 sign-in and removal, macOS login, live systemd startup and cross-machine delivery. PowerShell and Windows launcher checks used Linux and mocks.
- **Deviations**
  - The Windows shortcut uses JScript through Windows Script Host to avoid depending on optional VBScript. Automatic startup requires Windows Script Host. See [installation](docs/INSTALL.md#put-the-watchdog-on-a-second-machine).

## Unreleased · phone switch

- **Verified**
  - Bilingual signed page, POST-only per-app controls, CLI send, link and revoke, fake notifications, next-request shutdown, injection and mobile axe checks. The build passed with 126 Node tests, 102 browser tests and 7,740 bytes gzip.
- **Not verified**
  - Live phone delivery, hosted proxy behavior and physical screen readers.
- **Deviations**
  - The signed page extends CLI administration with on/off only. Switch links expire in 24 hours by default. An explicit send retries failed channels twice while the CLI is running.

## Unreleased · time and check names

- **Verified**
  - Per-app IANA zones for alerts and incident fallback times, local browser times and readable, scrubbed check names. The build passed with 121 Node tests, 96 browser tests and 7,740 bytes gzip.
- **Not verified**
  - Live delivery, physical devices, manual WCAG conformance and upgrades of production databases.
- **Deviations**
  - Invalid environment defaults warn and use UTC. Invalid `vigla app tz` changes fail. Both languages use short ICU zone labels from English. See the [build report](docs/BUILD-REPORT.md) for the Cloud browser setup.

## Unreleased · v1 review build

- Added bounded browser and Node.js recorders, a shared scrubber and explicit checks.
- Added a self-hosted SQLite collector, issue grouping, source maps, bilingual incident pages and alert channels.
- Added an independent watchdog, a demo site, deployment files and automated acceptance tests.
- Review fixes: no relaunch of packaged apps, no use of the host's keepalive budget, delivery when a process exits, readable paths and Greek labels, separate issues per request, storage ceilings and a limit per visitor behind a proxy.

Review [verification and open limits](docs/BUILD-REPORT.md) before deployment.
