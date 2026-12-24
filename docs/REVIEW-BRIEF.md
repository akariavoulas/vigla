# Review brief

You are reviewing a first build of Vigla made by another agent. The owner will put this tool inside applications he depends on, and he has said plainly that he is nervous about it breaking them. Your review is the reason he is willing to let a builder he trusts less do the bulk of the work. So the useful review here is the one that tries to break the build, not the one that confirms it looks reasonable.

Read `docs/PLAN.md` first, then `docs/BUILD-REPORT.md`, then the code.

## What to establish

1. **Does it do what the report says?** Install from a clean clone and run every command in `AGENTS.md`. Compare the output with the builder's "Verified" list. Anything that does not reproduce is your first finding.

2. **Can the recorder hurt its host (R1)?** Read every place where recorder code is entered from the host: `init`, each installed handler, each wrapped function such as `fetch`, each timer callback. For each, find a way an exception, a rejection or a long synchronous run could escape, and write a test that tries it. Pay attention to the places a blanket try/catch does not cover: asynchronous continuations, getters on hostile objects passed as errors (an "error" that is a Proxy, or has a throwing `toString`, or a circular structure), re-entrancy when the recorder's own send fails inside the patched `fetch`, and host code that replaces a handler after the recorder installed its own.

3. **Can personal data get out (R2)?** Try to get an e-mail address, a phone number, a name in a file path, a token in a URL and Greek free text through the browser recorder into the collector's database by every route the event format offers. Check that the collector scrubs again on arrival and that the client address is never written.

4. **Is the collector safe against a hostile sender?** Ingest keys are public. Try oversized bodies, deeply nested JSON, wrong types, a flood from one key, and an error message containing markup aimed at the incident page. Check the signed links: expiry, tampering, reuse on another issue.

5. **Are the limits real (R4)?** Queue length, events per minute, repeats per fingerprint, alerts per hour. Find each constant, then find the test that proves it holds under a storm.

6. **Does the self-watching work?** Stop the collector; stop the watchdog; make the alert channel fail. In each case establish who notices and how long it takes.

7. **Are the alert bodies really what Alektor sends?** Compare with `bin/alerts.cjs` in the public repository `github.com/akariavoulas/alektor`.

8. **Do the docs promise only what `docs/PLAN.md` section 2 allows?**

## What to do with what you find

Work on a branch `review/opus-v1` from the builder's branch. Fix what you can fix with confidence, each fix with a test that fails before it and passes after. Leave larger design problems unfixed and described.

Write `docs/REVIEW-REPORT.md` with, in this order:

- A verdict in three lines: is it safe to try on a live site that the owner controls, yes or no, and the one or two reasons.
- Findings, most serious first. For each: what is wrong, how to see it (a command or a test name), whether you fixed it, and what remains.
- What you ran and what you could not run, kept as separate lists. A check you could not run is reported as not run.
- Anything in the plan itself that you think is wrong. The plan was written before any code existed and can be mistaken.

The coordinator reads your report next and repeats the acceptance tests on real machines, so state how sure you are of each finding and whether you observed it or inferred it from reading.
