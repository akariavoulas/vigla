# Data inventory and disclosure guidance

## What travels

A recorder sends a public app key and events to the configured collector. The collector chooses the app. A record includes an event UUID, time, type, platform, SDK and version, release and environment. The context uses a random session UUID, age in seconds, online indicator and available technical details. In browsers those details include the page path, optional route, language, viewport class, device class, browser and OS with major versions where recognizable. Node supplies server and OS labels. A heartbeat declares its interval.

Failures can include a technical name, selected diagnostic words and frames with file, function, line, column and app flag. Breadcrumbs can show navigation, visibility, click tag/ID/role/data-vigla-name, network method/path/status/duration and markers for console errors. Checks include the developer's label. No persistent user or device ID is created. Session counts are approximate and reflect retained events.

## What stays out

The recorder does not inspect form values, rendered text, typed keys, screenshots, sound, clipboard, cookies, host local storage, request or response content of the application, headers or query parameters. It strips URL queries and fragments. The recorder must read its own collector replies to receive limits. No action replays or user profiles are produced.

The same scrubber runs before queueing and before collector storage. It targets emails, phone and long digit patterns, IBAN-like sequences, IPs, bearer tokens, JWTs, long key-like strings and home-directory names. Free error messages are reduced to recognized diagnostic terms. Greek diagnostic words are replaced on the device by their English equivalents, so no Greek message text is sent. The label of `Vigla.check` is sent as written, in any script. File names of scripts are kept whole, because source maps are found by them. Heuristics cannot identify every personal name or secret. Never put personal data in paths, IDs, release names, check names, app metadata or filenames. Audit representative payloads before enabling a site. Do not deploy on routes that cannot meet that constraint.

Network infrastructure necessarily sees the connection address. The collector uses the socket address in memory for rate limiting and does not write it to its database. Reverse proxies, DNS providers and hosting infrastructure have separate logging policies. Disable request and access logs containing personal data or signed URLs. Fetch omits credentials. Use a separate cookie-free collector domain and a no-referrer policy.

## Recipients and lifetime

- The in-memory queue has 30 slots. Opt-in persistence writes a scrubbed queue without its session ID to dedicated IndexedDB or an owner-only Node file. Unsent records may survive indefinitely until delivery, clearing or deletion. Disable and remove the dedicated store when retiring an integration.
- The collector keeps events for 30 days and inactive issues for 180 days by default. Daily deletion reuses SQLite space. This is logical deletion. WAL files and backups have their own lifetime. Delivery outcomes stay for 30 days. App configuration, last heartbeat state and uploaded map metadata persist. Protect the volume and set a backup expiry.
- Alerts send the selected summary, counts, location, app name and signed link to the configured phone provider, webhook or local program. Anyone with the link can see and update that incident until expiry. Providers, notification history and lock screens can expose it. The watchdog contacts the collector and its own configured alert destinations. There is no analytics or AI provider.

## Suggested policy text

> We collect limited technical diagnostics when the app fails, including the time, software version, the affected page or file, recent action categories and a random identifier for the current session. We use these records to investigate reliability problems. We operate the collector and send incident summaries to our configured alert services. Our default retention is 30 days for event details and 180 days for inactive issues. The recorder does not collect form contents, page text, audio or screens.

Adapt the paragraph to your actual retention, hosting, recipients, consent basis, opt-in storage and contact process. Mention any personal data present in your own metadata.

## Store forms

This is guidance, not legal advice. Version 1 covers websites and Node.js. There is no native mobile SDK. If you embed the website in a mobile app, check the current store definitions and actual network traffic for the entire product.

- **Apple App Privacy** — review Diagnostics including Crash Data, Performance Data and Other Diagnostic Data. Review Usage Data / Product Interaction for click and navigation metadata, and Identifiers if your implementation can associate sessions with a person or device. Declare the actual purposes, linkage and tracking practices across all SDKs.
- **Google Play Data safety** — review App info and performance including crash logs and diagnostics, App activity including app interactions, and Device or other IDs if applicable. Assess collection, sharing, optionality, purposes, transport encryption and deletion. Check how hosted collectors, alert processors and WebViews affect your answers.

Do not claim that a build collects no data merely because it runs on your own server.

## Optional: error messages

An app can be switched to keep the developer's own error sentence (see the integration guides). This is off for every app until its owner turns it on in the recorder and on the collector. When it is on, the privacy text of that app should say that the text of error messages is collected after automatic removal of addresses, numbers and keys.
