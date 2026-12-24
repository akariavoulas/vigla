# Vigla v1 review report

Reviewed: `codex/build-v1` at `872a648`. Fixes: `review/opus-v1`.

## Verdict

**As built: no. With the fixes on this branch: yes, on one small site the owner controls, and not yet inside Maestro or any app that handles voice, screen content or delivery documents.**
The first build could harm its host in two ways (F1, F2), and it lost the crash of a typical server (F3).
What remains is not a danger to the host. It is usefulness: an error whose words Vigla does not know still reaches the phone as "Something failed", without its message (O1).

## Findings

Each one says how it was established. **Observed** means I ran it and saw it. **Inferred** means I read it in the code. "Test" names a test in `tests/regressions.test.mjs` or, where marked e2e, `e2e/regressions.spec.mjs`. Unless noted, that test fails on the first build and passes now.

### Harm to the host (R1)

**F1. A crash inside a packaged app started the app again, without end.** Observed. Fixed.
On a crash the Node recorder starts `process.execPath` as a helper. In Electron and in a single-file executable that is the application itself. I built a real single-file executable with the recorder: one start led to launch after launch, each crashing in turn, until a counter in my probe stopped it at six. Now the helper starts only from a plain `node` binary, and a process the recorder started never records. The same executable now launches once.
Test: "a packaged app is never started again by its own crash".
Remains: Electron itself was not run, only a single-file executable. In both, a crash is delivered at the next start, and only with `persist: true`.

**F2. With a slow collector, the host's own `sendBeacon` and keepalive requests failed.** Observed in Chromium, Firefox and WebKit. Fixed.
A page has 64 kB of keepalive data in all. Every recorder request used it, up to 60 kB for as long as the collector was silent. The host's 30 kB beacon returned `false` and its keepalive `fetch` was rejected. In Firefox the beacon passed and the `fetch` was rejected. Ordinary requests no longer use keepalive, and the last one when the page is left takes at most 12 kB.
Test (e2e): "a hanging collector leaves the host its own keepalive budget".

### Lost reports

**F3. The usual way a server crashes was not reported.** Observed. Fixed.
Nothing arrived when the host had an `uncaughtException` handler that logs and calls `process.exit`, when it had an `unhandledRejection` handler that does so, or when a short program such as Alektor captured an error and ended. The crash was also lost during backoff, and behind 20 earlier events. What is still waiting now leaves at the `exit` event. Exit code and output are identical to a run without Vigla.
Tests: four named "delivered and unchanged for the host", and "the crash itself is sent after 25 other failures and during backoff".
Remains: a killed process, exhausted heap memory and a native fault send nothing. Only the heartbeat shows them.

**F4. Unrelated failures became one issue, so ignoring one silenced the others.** Observed. Fixed, with one trade-off.
All failed requests of an app were one issue, whatever the address. So were all missing scripts, all checks whose name has a space or a Greek letter, and all unrecognized errors thrown in one function or in anonymous functions. Requests are now grouped by path without numbers, files by path and checks by name. Unrecognized errors also use the source line.
Tests: "Greek checks and checks with spaces are separate issues", "failed requests are grouped by endpoint, not by record", "unrecognized failures in one function are told apart by their place", and e2e "different requests and files that fail are different issues".
Remains: an unrecognized error whose line moves in a new release is announced again as new. I preferred that to hiding a second problem.

**F5. The page-hide beacon was refused by the collector in Firefox and Safari.** Observed. Fixed.
The beacon was used exactly on pages with a no-referrer policy, and there these browsers send `Origin: null`, which the collector answers with 403. On the first build the test failed in WebKit in three runs of three, in Firefox in two of three, and never in Chromium. The beacon is gone and keepalive `fetch` does the work in all three.
Test (e2e): "the last failure before leaving arrives, policy no-referrer".

**F6. An alert was dropped after five minutes without the phone service.** Observed. Fixed.
It now retries for about four and a half hours.
Test: "an alert survives an hour without the phone service".

**F7. Old heartbeats pushed real failures out of the queue in a long outage.** Observed. Fixed: at most one heartbeat waits.

**F8. A check that returned a promise of another library always counted as passed.** Observed. Fixed.

### False alarms

**F9. Leaving a page while something was loading raised "Request failed"** in Firefox and WebKit, which includes every iPhone. A request that the host cancelled itself did so in all three engines. Observed. Fixed.
Test (e2e): "cancelled requests and requests cut by leaving are not failures".

**F10. A healthy system set off the watchdog on day 30.** Observed on an accelerated clock. Fixed.
Delivery results older than 30 days were deleted, and the watchdog reads "no result" as "channel broken".
Test: "forty days without incidents are not a failure of the channel".

**F11. After any collector outage longer than the grace period, every app with a heartbeat was reported as quiet.** Observed. Fixed.
Test: "a restart of the collector does not accuse the apps of silence".

**F12. One failed request that nobody catches gave two issues and two alerts. A click on a form that has a field named `id` gave a "Recording failed" alert.** Observed in all engines. Fixed, both with e2e tests.

### Alerts that could not be used

**F13. Most real paths were erased.** Observed. Fixed.
The rule for long keys also matched slashes. `/srv/app/services/orders.js` was sent as `~.js` and `/checkout/payment/confirm` as `~`. Methods (`Order.pay`), async frames, constructors, names over 23 characters and Windows paths with spaces were lost too.
Tests: "ordinary file and page paths stay readable", "methods, constructors and long identifiers keep their names", "async frames, constructors and paths with spaces are read from a stack".
Remains: see O2. The old rule also erased some names by accident.

**F14. Source maps worked for the demo and failed for common bundlers.** Observed. Fixed.
The recorder erased the hash in names like `main.0123456789abcdef0123.js` and the folders of Next.js, so no map was found.
Test: "source maps work with the hashed names of common bundlers".

**F15. Rules passed their tests and missed the real errors.** Observed. Fixed for the cases listed.
There were 27 rules as reported. Their tests feed one trigger word, for example "quota". A real storage-full, permission or timeout error is a `DOMException`, whose name and message the recorder did not read. Node's "fetch failed", Safari's "Load failed", Firefox's "too much recursion" and every `ReferenceError` were unknown as well. There are 29 rules now, and tests that raise the real errors in Node and in the three engines.

**F16. The alert did not say which check, request or file had failed.** Observed. Fixed. It also gives the count at 10, 100 and 1000.

### Collector

**F17. One visitor could block everyone behind the documented reverse proxy.** Observed. Fixed by a setting.
All visitors shared one budget of 240 requests per minute, and requests without a valid key counted. `VIGLA_TRUST_PROXY=1`, now in the install guide, counts by the address the proxy reports. The address is still never stored.

**F18. A public key could fill the disk.** Observed: 26 MB in one accepted minute, which is 38 GB per day. Fixed by a ceiling of 20,000 events and 5,000 issues per app.

**F19. The 30-day deletion never ran if the machine restarted daily.** Observed: an event was still there after 60 days. Fixed: it also runs at start.

**F20. On Windows an Alektor installed by its own installer was never found.** Inferred from Alektor's installer, which uses npm and so creates `alektor.cmd`, while Vigla looked for `alektor.exe`. Fixed and tested on Linux with a simulated Windows folder. Not run on Windows.

**F21. An expired link showed `{}` on the phone.** Observed. Fixed: a short explanation in both languages. The collector also warns at start when no alert channel is configured.

### Open, not fixed

**O1. The developer's own message never arrives.** Observed. Design decision needed.
Only words from a fixed list leave the device. "Invoice total mismatch" arrives empty, on the alert and on the incident page. This is a strict and safe reading of R2, stricter than section 6.2, which asks for patterns to be replaced. I recommend a per-app option, off by default, that sends the message after pattern scrubbing. It suits a shop site. It does not suit an app whose errors can contain speech or customer data.

**O2. Names in Latin letters can pass.** Observed. `/customers/papadopoulos`, `id="customer-Papadopoulos"` and a `check` name are sent. No pattern can recognize them. Because of F13, longer paths of this kind pass as well. I added a rule for two capitalized words (`Maria-Papadopoulou`). Look at the real addresses of an app before connecting it.

**O3. The hourly limit can delay "the app went quiet" by up to an hour.** Observed: 60 minutes, when six alerts had already gone out.

**O4. Anyone who reads the public key can use up the six alerts of an hour and so hide a real one.** Inferred. The origin check does not stop a program that sends any origin. There is also no command to replace a key or delete an app.

**O5. A channel that breaks is noticed only when the next alert fails.** Inferred from the code. The watchdog also raises an alarm on a new installation until one alert has been delivered (observed), which is why the guide says to run `vigla test` first.

**O6. Links expire after 24 hours.** I would allow seven days, since a new link needs a command on the server.

**O7. "Occurrences" counts reports, not occurrences.** Inferred. After three repeats per session only a local counter rises, and the event format has no field to send it.

**O8. Smaller points.** The extension point for an AI explainer exists but nothing calls it. The collector does not serve `recorder.js`, so the site owner copies it. `alektor notify` is stopped after five seconds although its own retries can last longer, which may give a duplicate (inferred). The browser script has 621 bytes left of its 8,192.

### Answers to the coordinator's questions

**Is it thinner than reported?** Mostly not. The 27 rules, the watchdog as a separate program without dependencies, the source maps, the three channels and the signed page are real. The gap was between the demo and real use: F13, F14 and F15 passed every test, because the tests used short paths and single trigger words.

**Greek.** On the first build a Greek message became an empty text, cause unknown, and all Greek checks were one issue. Greek text in messages, check names, folders and clicked elements was replaced before sending, so I found no leak of personal data in Greek, but the alerts were of little use. Now Greek diagnostic words are replaced on the device by their English equivalents from the fixed list. "Αποτυχία σύνδεσης με τη βάση δεδομένων" gives «Η σύνδεση απέτυχε». Names, addresses and other words are still dropped. I repeated this on the fixed build with a Greek page in the three browsers and with hand-made requests: the one Greek text that is sent is the label of `Vigla.check`, which the developer writes. O1 applies to Greek and English alike.

**Node.** Node 26 is the active LTS line, as the builder says. The code does not need it.

| Node | Collector and watchdog, 110 tests | Recorder inside a host program |
| --- | --- | --- |
| 18.20 | does not start, no `node:sqlite` | first build silently recorded nothing, works now |
| 20.20 | does not start, no `node:sqlite` | works |
| 22.13, 22.24 | pass, Node prints an "experimental" warning for SQLite | works |
| 24.24 | pass | works |
| 26.15 | pass | works |

The first build failed 2 of its 74 tests on 22 and 24. Both were expectations of the test, not faults. `engines` now says 22.13 or later, and 18 or later for the recorder. The image stays on 26.

**T4 and T8.** T4: the builder's substitute was weaker, but the rule holds. With 10,000 truly uncaught errors the host's own handler ran 10,000 times in all engines, three events were stored and one issue opened. This is now a test. T8: exit code and output were identical in every case I tried. R1 held there, except for F1. Delivery was the weak part (F3). "Best effort" remains the correct promise.

### Who notices when something stops

| What stops | Who tells the owner | When |
| --- | --- | --- |
| Collector | Watchdog, directly | second failed round, 5 to 10 minutes |
| Watchdog | Collector | 15 minutes |
| Phone channel | Watchdog, by its own channel | 5 to 10 minutes after the first alert that fails, not before |
| Both machines | Nobody | |

The times come from the code and from tests on a shortened clock, not from waiting.

## What I ran

- Clean install, build, smoke test and size check on Node 26.15.1.
- Before my changes: 74 of 74 unit tests and 60 of 60 browser tests, the same counts as the builder's report. Script 6,111 bytes.
- After: 110 of 110 unit tests on Node 22.13, 24.24 and 26.15, and 93 of 93 browser tests, 31 in each of Chromium 161, Firefox and WebKit 27.2. Script 7,571 bytes.
- The new tests on the first build: 30 of 34 unit tests and 22 of 33 browser tests fail. The rest are guards, or cases that were already right in some engine.
- I changed four existing tests. The hostile-object test now expects the host's error instead of a recorder fault. T8 accepts how Node before 26 names a throw at the top level. The stored-queue test blocks at the server. The rule list has two more cases.
- Docker image built with the proxy certificate of this workspace, then the container smoke test, health, user 1000, file modes 600, data after a restart, off switch and clean stop.
- Personal data in 26 fields of hand-made events, tampered links, 256 idle connections, hostile collectors against the Node recorder, and every browser function the recorder uses broken in turn.
- Cost: 60 captures, the limit per second, took 31 ms with full breadcrumbs and deep stacks. After 5.9 million captures in 30 seconds with the collector down, memory had grown by 144 kB.

## What I could not run

- A real phone, Bark, ntfy.sh or an installed Alektor. The bodies were compared with `bin/alerts.cjs`, and the fields are the same. Alektor also repeats the link in two headers. Vigla sends it in the body only. Alektor replaces a link that is not HTTPS with its own home page, so `VIGLA_URL` must be HTTPS.
- Windows: the sign-in script, the hidden start and the Alektor lookup.
- Edge, Safari on a real iPhone, in-app browsers and older browser versions.
- A reverse proxy with HTTPS, a Docker build without the workspace certificate, and Electron.
- The real five-minute schedule, and any run longer than a minute.

## What I think is wrong in the plan

1. **6.4 asks for `sendBeacon`.** It cannot work together with the origin check of 7.2 on pages with a no-referrer policy (F5).
2. **6.5 speaks of "a short window to send first" in a crash.** Node gives no such window without changing how the program ends. A helper process is the only way, and it is not available in packaged apps (F1).
3. **7.4 leaves the address of a failed request and the name of a check out of the fingerprint.** That merges unrelated problems (F4).
4. **7.6 counts "the app went quiet" in the six alerts per hour.** The worst event should not wait behind lesser ones (O3).
5. **6.1 and 6.3 ask for a counter after three repeats, but the event has no field for it** (O7).
6. **5 asks for the current LTS everywhere.** That is right for the collector. A recorder has to run on whatever its host runs, and Alektor supports Node 18.
7. **6.2 and T6 do not say what should happen to free text in an error message.** The builder dropped it all. The plan should decide (O1).
