import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { cli, Store } from "@vigla/collector";
import { event, listen, setup } from "./helpers.mjs";

const command = ({ dir, url }, action, env = {}, ...options) =>
  promisify(execFile)(
    process.execPath,
    ["apps/collector/dist/index.js", "switch", action, ...options],
    { env: { VIGLA_DATA: dir, VIGLA_URL: url, ...env } },
  );
const post = (url, body = "app=demo&state=off") =>
  fetch(url, {
    method: "POST",
    body: new URLSearchParams(body),
    redirect: "manual",
  });

const day = 86400000;

test("CLI --days 180 signs a fixed expiry, displayed in the owner zone through day 100 and enforced on GET and POST", async (t) => {
  const previous = process.env;
  process.env = { ...previous, VIGLA_TZ: "Europe/Athens", VIGLA_LANG: "en" };
  t.after(() => {
    process.env = previous;
  });
  const until = Date.parse("2026-12-24T22:04:05Z");
  const start = until - 180 * day;
  let now = start;
  const { s, url, key } = await setup(t, { now: () => now });
  cli(s, ["app", "tz", "demo", "America/New_York"]);
  const log = t.mock.method(console, "log", () => {});
  cli(s, ["switch", "link", "--days", "180"]);
  const issued = new URL(log.mock.calls[0].arguments[0]);
  assert.equal(issued.searchParams.get("expires"), String(until));
  const link = url + issued.pathname + issued.search;
  now = start + 100 * day;
  const page = await fetch(link);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(
    html,
    /<time datetime="2026-12-24T22:04:05.000Z">Dec 25, 2026, 00:04:05 .*Europe\/Athens<\/time>/,
  );
  assert.match(html, /vigla switch revoke.*immediately/);
  assert.match(html, /Home Screen/);
  assert.equal(s.app(key).enabled, 1);
  assert.equal((await post(link)).status, 303);
  assert.equal(s.app(key).enabled, 0);
  now = until - 1;
  const access = s.authorizeSwitch(issued);
  assert.ok(access);
  now = until;
  assert.equal(s.setEnabled("demo", true, access), false);
  assert.equal((await fetch(link)).status, 404);
  now = start + 181 * day;
  assert.equal((await fetch(link)).status, 404);
  assert.equal((await post(link, "app=demo&state=on")).status, 404);
  assert.equal(s.app(key).enabled, 0);
});

test("switch days default to one and accept only a single whole number from 1 through 365", async (t) => {
  const now = Date.now();
  const ctx = await setup(t, { now: () => now });
  const log = t.mock.method(console, "log", () => {});
  for (const days of [undefined, 1, 365]) {
    cli(ctx.s, ["switch", "link", ...(days ? ["--days", String(days)] : [])]);
    const link = new URL(log.mock.calls.at(-1).arguments[0]);
    assert.equal(
      Number(link.searchParams.get("expires")),
      now + (days ?? 1) * day,
    );
  }
  for (const value of [
    "0",
    "366",
    "1.5",
    "x",
    "-1",
    "1e2",
    "0x10",
    "+2",
    "2 ",
    "",
  ]) {
    for (const action of ["link", "send"])
      assert.throws(() => cli(ctx.s, ["switch", action, "--days", value]));
  }
  for (const args of [
    ["link", "--days"],
    ["link", "--days", "3", "--days", "4"],
    ["link", "--other", "3"],
    ["revoke", "--days", "1"],
  ])
    assert.throws(() => cli(ctx.s, ["switch", ...args]));
  assert.equal(log.mock.callCount(), 3);
  assert.ok(ctx.s.authorizeSwitch(new URL(log.mock.calls[0].arguments[0])));
});

test("wrong, missing, expired and incident tokens have the unknown path response for GET and POST", async (t) => {
  let now = Date.now();
  const { s, app, key, url } = await setup(t, { now: () => now });
  s.ingest(app, [event()]);
  const issue = s.db.prepare("SELECT id FROM issues").get();
  const link = url + s.switchLink();
  const incident = url + s.link(issue.id);
  const wrong = link.slice(0, -1) + (link.endsWith("a") ? "b" : "a");
  async function hidden(path) {
    for (const request of [fetch, post]) {
      const unknown = await request(url + "/missing");
      const res = await request(path);
      assert.equal(res.status, 404);
      assert.equal(await res.text(), await unknown.text());
      for (const name of [
        "content-type",
        "cache-control",
        "location",
        "content-security-policy",
        "x-robots-tag",
        "referrer-policy",
      ])
        assert.equal(res.headers.get(name), unknown.headers.get(name));
    }
  }
  for (const path of [
    url + "/s",
    wrong,
    link + "&app=demo&state=off",
    link + "&sig=duplicate",
    url + "/s" + new URL(incident).search,
    link.replace(/expires=\d+/, "expires=" + (now + 1000)),
  ])
    await hidden(path);
  assert.equal(
    (await fetch(url + "/i/" + issue.id + new URL(link).search)).status,
    403,
  );
  now += 86400000;
  await hidden(link);
  assert.equal(s.app(key).enabled, 1);
});

test("only explicit POST changes one app, returning the new state through a redirect", async (t) => {
  const { s, key, url, post: ingest } = await setup(t);
  const other = s.create("other");
  const link = url + s.switchLink();
  const r = await fetch(link);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("referrer-policy"), "no-referrer");
  assert.match(r.headers.get("x-robots-tag"), /noindex/);
  assert.equal(r.headers.get("cache-control"), "no-store");
  const html = await r.text();
  assert.ok(
    !html.includes(key) && !html.includes(other) && !html.includes(s.secret),
  );
  const csp = r.headers.get("content-security-policy");
  for (const directive of [
    "default-src 'none'",
    "script-src 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ])
    assert.ok(csp.includes(directive));
  assert.ok(
    csp.includes(
      "style-src 'nonce-" + html.match(/<style nonce="([^"]+)"/)[1] + "'",
    ),
  );
  assert.equal((await fetch(link, { method: "PUT" })).status, 405);
  assert.equal(
    (await fetch(link, { method: "POST", body: "app=demo&state=off" })).status,
    415,
  );
  for (const form of [
    "app=demo",
    "state=off",
    "app=demo&state=toggle",
    "app=demo&app=other&state=off",
    "app=demo&state=off&state=on",
  ])
    assert.equal((await post(link, form)).status, 400);
  assert.equal((await post(link, "app=missing&state=off")).status, 404);
  assert.equal(
    (await post(link, "app=" + "x".repeat(300) + "&state=off")).status,
    413,
  );
  assert.equal(s.app(key).enabled, 1);
  for (let n = 0; n < 2; n++) {
    const response = await post(link);
    assert.equal(response.status, 303);
    assert.equal(url + response.headers.get("location"), link);
    assert.equal(s.app(key).enabled, 0);
    assert.equal(s.app(other).enabled, 1);
  }
  assert.equal((await (await ingest()).json()).enabled, false);
  assert.equal(s.db.prepare("SELECT count(*) n FROM events").get().n, 0);
  assert.equal((await post(link, "app=demo&state=on")).status, 303);
  assert.equal((await (await ingest()).json()).enabled, true);
});

test("switch requests have a separate, bounded client budget", async (t) => {
  let now = Date.now();
  const {
    s,
    url,
    key,
    post: ingest,
  } = await setup(t, { client: 1, now: () => now });
  const link = url + s.switchLink();
  assert.equal((await fetch(link)).status, 200);
  assert.equal((await post(link)).status, 429);
  assert.equal((await fetch(url + "/s")).status, 404);
  assert.equal((await ingest()).status, 200);
  assert.equal(s.app(key).enabled, 1);
  now += 60000;
  assert.equal((await post(link)).status, 303);
});

test("CLI revokes all switch links across processes, including forms in flight, without touching incidents or watchdog", async (t) => {
  const ctx = await setup(t);
  const { s, app, dir, key, url } = ctx;
  s.ingest(app, [event()]);
  const incident = url + s.link(s.db.prepare("SELECT id FROM issues").get().id);
  const watch = s.enrollment(url);
  const old = url + s.switchLink();
  const printed = (
    await command(ctx, "link", {}, "--days", "365")
  ).stdout.trim();
  assert.equal((await fetch(printed)).status, 200);
  const access = s.authorizeSwitch(new URL(printed));
  assert.ok(access);
  await command(ctx, "revoke");
  assert.equal(s.setEnabled("demo", false, access), false);
  for (const link of [old, printed]) {
    assert.equal((await fetch(link)).status, 404);
    assert.equal((await post(link)).status, 404);
  }
  const restart = new Store(dir);
  try {
    assert.equal(restart.authorizeSwitch(new URL(old)), undefined);
    assert.deepEqual(restart.enrollment(url), watch);
  } finally {
    restart.db.close();
  }
  assert.equal((await fetch(incident)).status, 200);
  assert.equal((await fetch(url + s.switchLink())).status, 200);
  assert.equal(s.app(key).enabled, 1);
});

test("switch send delivers to configured fake phones, retries only a failed channel and prints no link", async (t) => {
  const ctx = await setup(t);
  const calls = [];
  let retry = true;
  const phone = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    calls.push(JSON.parse(body));
    if (req.url === "/push" && retry) {
      retry = false;
      res.statusCode = 503;
    }
    res.end('{"code":200}');
  });
  const dest = await listen(phone);
  t.after(() => phone.close());
  await assert.rejects(command(ctx, "send"));
  await assert.rejects(
    command(ctx, "link", { VIGLA_URL: "http://example.test" }),
  );
  const before = Date.now();
  const { stdout, stderr } = await command(
    ctx,
    "send",
    {
      VIGLA_TZ: "Europe/Athens",
      VIGLA_LANG: "el",
      VIGLA_TOPIC: randomUUID(),
      VIGLA_BARK_KEY: randomUUID(),
      VIGLA_PHONE: "both",
      VIGLA_BARK_SERVER: dest,
      VIGLA_SERVER: dest,
    },
    "--days",
    "180",
  );
  assert.doesNotMatch(stdout + stderr, /sig=|expires=/);
  assert.equal(calls.length, 3);
  const link = calls.find((c) => c.topic).click;
  const until = Number(new URL(link).searchParams.get("expires"));
  assert.ok(until >= before + 180 * day && until <= Date.now() + 180 * day);
  const date = new Intl.DateTimeFormat("el", {
    timeZone: "Europe/Athens",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(until);
  for (const call of calls) {
    const message = call.body ?? call.message;
    assert.ok(message.includes(date));
    assert.match(message, /ισχύει έως.*Europe\/Athens/);
    assert.match(message, /vigla switch revoke.*αμέσως/);
    assert.match(call.title, /Καταγραφή/);
    assert.equal(call.url || call.click, link);
  }
  assert.equal((await fetch(link)).status, 200);
  assert.deepEqual(
    ctx.s.db
      .prepare("SELECT ok FROM attempts WHERE channel='bark' ORDER BY id")
      .all()
      .map((row) => row.ok),
    [0, 1],
  );
  assert.equal(ctx.s.db.prepare("SELECT count(*) n FROM issues").get().n, 0);

  const defaultStart = Date.now();
  await command(ctx, "send", { VIGLA_TOPIC: randomUUID(), VIGLA_SERVER: dest });
  assert.equal(calls.length, 4);
  const last = calls.at(-1);
  const expiry = Number(new URL(last.click).searchParams.get("expires"));
  assert.ok(expiry >= defaultStart + day && expiry <= Date.now() + day);
  const utc = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(expiry);
  assert.ok(last.message.includes("Link valid until " + utc));
  assert.match(last.message, /UTC.*vigla switch revoke.*immediately/);
});
