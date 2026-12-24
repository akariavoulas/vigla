import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Alerts, cli, Store } from "@vigla/collector";
import { event, setup } from "./helpers.mjs";

test("old apps migrate once with the configured default and CLI validates named zones", async (t) => {
  const { dir, key, s } = await setup(t);
  s.db.exec(
    "UPDATE apps SET enabled=0,messages=1; ALTER TABLE apps DROP COLUMN tz",
  );
  const run = (tz, ...args) =>
    execFileSync(
      process.execPath,
      ["apps/collector/dist/index.js", "app", ...args],
      {
        env: { VIGLA_DATA: dir, VIGLA_TZ: tz },
        encoding: "utf8",
      },
    );
  assert.match(run("Europe/Athens", "list"), /tz.*\n[\s\S]*Europe\/Athens/);
  const old = s.app(key);
  assert.equal(old.tz, "Europe/Athens");
  assert.equal(old.enabled, 0);
  assert.equal(old.messages, 1);
  run("Asia/Tokyo", "create", "new");
  assert.equal(
    s.db.prepare("SELECT tz FROM apps WHERE id='new'").get().tz,
    "Asia/Tokyo",
  );
  run("", "create", "utc");
  assert.equal(
    s.db.prepare("SELECT tz FROM apps WHERE id='utc'").get().tz,
    "UTC",
  );
  for (const zone of ["Bad/City", "+03:00", "", undefined])
    assert.throws(() => cli(s, ["app", "tz", "demo", zone]));
  assert.throws(() => cli(s, ["app", "tz", "missing", "UTC"]));
  assert.deepEqual(s.app(key), old);
  run("", "tz", "demo", "America/New_York");
  const reopened = new Store(dir);
  try {
    assert.equal(reopened.app(key).tz, "America/New_York");
  } finally {
    reopened.db.close();
  }
});

test("alerts and fallback use the app zone at the instant, including a DST jump", async (t) => {
  const first = Date.parse("2026-12-24T08:04:00Z");
  const { s, key, app, url } = await setup(t, { now: () => first });
  const e = event("check");
  e.error.name = "Έλεγχος (α, β) [date]: /pay";
  e.breadcrumbs = [{ ts: first - 1000, cat: "nav", msg: "checkout", data: {} }];
  s.ingest(app, [e]);
  const issue = s.db.prepare("SELECT * FROM issues").get();
  const alerts = new Alerts(s, {});
  const message = (first) => alerts.notice({ ...issue, first }, "new").message;
  cli(s, ["app", "tz", "demo", "Europe/Athens"]);
  assert.equal(s.app(key).tz, "Europe/Athens");
  assert.match(message(first), /since Dec 24, 10:04 GMT\+2/);
  assert.ok(message(first).includes(e.error.name));
  s.db.exec("UPDATE apps SET lang='el'");
  assert.match(message(first), /από 24\/12 10:04 GMT\+2/);
  assert.match(message(Date.parse("2026-03-29T00:59Z")), /29\/03 02:59 GMT\+2/);
  assert.match(message(Date.parse("2026-03-29T01:00Z")), /29\/03 04:00 GMT\+3/);
  const response = await fetch(url + s.link(issue.id));
  const html = await response.text();
  const nonce = /script-src 'nonce-([^']+)'/.exec(
    response.headers.get("content-security-policy"),
  )[1];
  assert.ok(html.includes('<script nonce="' + nonce + '">'));
  assert.ok(html.includes('<style nonce="' + nonce + '">'));
  assert.equal(
    html.match(/<time datetime="2026-12-24T08:04:00.000Z">/g).length,
    2,
  );
  assert.match(html, /<time datetime="2026-12-24T08:03:59.000Z">[^<]*10:03:59/);
});

test("stored check names are escaped even if a writer bypassed scrubbing", async (t) => {
  const { s, app, url } = await setup(t);
  s.ingest(app, [event("check")]);
  const name = "</p><script>window.injected=true</script>";
  s.db
    .prepare("UPDATE events SET body=json_set(body,'$.error.name',?)")
    .run(name);
  const issue = s.db.prepare("SELECT id FROM issues").get();
  const html = await (await fetch(url + s.link(issue.id))).text();
  assert.ok(!html.includes(name));
  assert.match(html, /&lt;script&gt;window.injected=true/);
});
