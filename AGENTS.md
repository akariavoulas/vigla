# Working in this repository

This repository holds **Vigla**, a flight recorder for applications. Read `docs/PLAN.md` before anything else: it is the specification, and sections 2 and 3 (what the product promises, and the five rules that are never broken) outrank every other consideration, including finishing a milestone.

## Who does what

Three agents work here in sequence, and the owner sees only the final result. He has asked not to be contacted until then, so do not stop to ask him questions.

1. **Builder** (Codex). Builds every milestone in `docs/PLAN.md` section 11, in order, in one pass.
2. **Reviewer** (Claude Opus). Reviews the builder's work independently, following `docs/REVIEW-BRIEF.md`.
3. **Final check** (Claude Fable, the coordinator). Runs the acceptance tests in `docs/PLAN.md` section 12 on real machines and delivers to the owner.

If you meet something the plan does not settle, choose the option that best protects rules R1–R5, write what you chose and why under "Decisions" in your report, and continue.

## Branches

- `main` holds the plan and nothing unreviewed.
- The builder works on `codex/build-v1` and opens a **draft** pull request into `main`.
- The reviewer works on `review/opus-v1`, branched from the builder's branch.
- Nobody merges into `main`, publishes a package, creates a release, or changes the repository's visibility. The coordinator does those after the owner approves.

## Builder: how to report

Keep `docs/BUILD-REPORT.md` up to date as you go. After each milestone add: what was built, the exact commands you ran, the counts of passed and failed tests as printed, and anything left undone.

Keep three lists at the top of the report and be strict about them:

- **Verified** — you ran it in this environment and saw it pass.
- **Not verified** — you wrote it but could not run it here (for example a browser engine that would not install, or Docker being unavailable). Say what stopped you.
- **Deviations** — every place where the result differs from the plan, with the reason.

A result you did not observe goes under "Not verified". The reviewer and the coordinator will re-run everything; an honest "not verified" costs minutes, while a wrong "verified" costs the owner's trust in the whole tool.

## Boundaries

- Work only in this repository. Other repositories of the owner are read-only references at most; `github.com/akariavoulas/alektor` is public and is the reference for the alert format.
- No secrets in the repository, in tests, or in examples. Test keys are generated at test time.
- No calls to third-party services in tests. Bark and ntfy are replaced by local fake servers.
- No telemetry of any kind to anyone but the collector the developer configured.
- Recorder packages (`core`, `browser`, `node`) take no runtime dependencies.
- Text shown to people (alerts, incident page, README) exists in English and Greek. Code, comments and commit messages are in English.

## Commands

The builder defines these in M0 and keeps them working from then on:

- `npm install` — install everything.
- `npm run build` — build all packages.
- `npm test` — unit and integration tests.
- `npm run e2e` — browser tests against the demo site.
- `npm run size` — check the browser recorder's size budget.
