import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { Store } from "@vigla/collector";
import { event, listen, setup } from "./helpers.mjs";

const command = ({ dir, url }, action, env = {}) =>
  promisify(execFile)(
    process.execPath,
    ["apps/collector/dist/index.js", "switch", action],
    { env: { VIGLA_DATA: dir, VIGLA_URL: url, ...env } },
  );
const post = (url, body = "app=demo&state=off") =>
  fetch(url, {
    method: "POST",
    body: new URLSearchParams(body),
    redirect: "manual",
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
  const printed = (await command(ctx, "link")).stdout.trim();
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
  const { stdout, stderr } = await command(ctx, "send", {
    VIGLA_LANG: "el",
    VIGLA_TOPIC: randomUUID(),
    VIGLA_BARK_KEY: randomUUID(),
    VIGLA_PHONE: "both",
    VIGLA_BARK_SERVER: dest,
    VIGLA_SERVER: dest,
  });
  assert.doesNotMatch(stdout + stderr, /sig=|expires=/);
  assert.equal(calls.length, 3);
  const link = calls.find((c) => c.topic).click;
  for (const call of calls) {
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
});
