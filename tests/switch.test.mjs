import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { createHash, createHmac, randomUUID } from "node:crypto";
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

const start = Date.parse("2026-01-08T22:04:05Z");

// Independently reproduce a link from the previous release, which signed
// generation and deadline only. The test store generates its own signing key.
function legacy(s, expires) {
  const { generation } = s.db
    .prepare("SELECT generation FROM switch_access")
    .get();
  const sig = createHmac("sha256", s.secret)
    .update(`vigla:switch:v1:${generation}:${expires}`)
    .digest("base64url");
  return `/s?expires=${expires}&sig=${sig}`;
}

test("a saved 180-day link renews on day 170, still works on day 340 and expires after inactivity", async (t) => {
  const previous = process.env;
  process.env = { ...previous, VIGLA_TZ: "Europe/Athens", VIGLA_LANG: "en" };
  t.after(() => {
    process.env = previous;
  });
  let now = start;
  const { s, url, key, dir } = await setup(t, { now: () => now });
  cli(s, ["app", "tz", "demo", "America/New_York"]);
  const log = t.mock.method(console, "log", () => {});
  cli(s, ["switch", "link", "--days", "180"]);
  const issued = new URL(log.mock.calls[0].arguments[0]);
  assert.equal(issued.searchParams.get("expires"), String(start + 180 * day));
  const link = url + issued.pathname + issued.search;
  now = start + 170 * day;
  const page = await fetch(link);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(
    html,
    /<time datetime="2026-12-24T22:04:05.000Z">Dec 25, 2026, 00:04:05 .*Europe\/Athens<\/time>/,
  );
  assert.match(html, /180 days/);
  assert.match(html, /renews each time you open it/);
  assert.match(html, /vigla switch revoke.*immediately/);
  assert.match(html, /Home Screen/);
  assert.equal(s.app(key).enabled, 1);
  now = start + 340 * day;
  const reopened = new Store(dir, () => now);
  try {
    assert.equal(reopened.authorizeSwitch(issued).until, start + 350 * day);
  } finally {
    reopened.db.close();
  }
  assert.equal((await post(link)).status, 303);
  assert.equal(s.app(key).enabled, 0);
  now = start + 520 * day - 1;
  const access = s.authorizeSwitch(issued);
  assert.ok(access);
  now++;
  assert.equal(s.setEnabled("demo", true, access), false);
  assert.equal((await fetch(link)).status, 404);
  assert.equal((await post(link, "app=demo&state=on")).status, 404);
  assert.equal(s.app(key).enabled, 0);
});

test("unused links expire independently, and only the digest and timing metadata reach SQLite", async (t) => {
  let now = start;
  const { s, url, dir } = await setup(t, { now: () => now });
  const first = s.switchLink(180);
  const unused = s.switchLink(180);
  assert.notEqual(first, unused);
  const digest = (path) => createHash("sha256").update(path).digest("hex");
  const rows = () => s.db.prepare("SELECT * FROM switch_links").all();
  assert.equal(rows().length, 2);
  now += 170 * day;
  assert.equal((await fetch(url + first)).status, 200);
  const values = rows();
  for (const path of [first, unused]) {
    const record = values.find((row) => row.hash === digest(path));
    assert.deepEqual(
      { ...record },
      {
        hash: digest(path),
        created: start,
        last_used: path === first ? now : null,
        days: 180,
        max_until: start + 1095 * day,
      },
    );
    const sig = new URL(path, url).searchParams.get("sig");
    for (const file of readdirSync(dir).filter((name) =>
      name.startsWith("events.sqlite"),
    )) {
      const db = readFileSync(dir + "/" + file);
      for (const secret of [path, sig, s.secret])
        assert.equal(db.includes(secret), false);
    }
  }
  now = start + 181 * day;
  assert.equal((await fetch(url + unused)).status, 404);
  assert.equal((await post(url + unused)).status, 404);
  s.retain();
  assert.deepEqual(
    rows().map((r) => r.hash),
    [digest(first)],
  );
  assert.equal((await fetch(url + unused)).status, 404);
  assert.equal((await fetch(url + first)).status, 200);
});

for (const max of [1095, 245, 50])
  test("the absolute cap stops renewal at day " + max, async (t) => {
    const previous = process.env;
    process.env = { ...previous, VIGLA_LANG: "en" };
    if (max === 1095) delete process.env.VIGLA_SWITCH_MAX_DAYS;
    else process.env.VIGLA_SWITCH_MAX_DAYS = String(max);
    t.after(() => {
      process.env = previous;
    });
    let now = start;
    const { s, url, key, dir } = await setup(t, { now: () => now });
    const link = url + s.switchLink(180);
    const cap = start + max * day;
    for (let n = 0; n < max; n += 100) {
      now = start + n * day;
      const response = await fetch(link);
      assert.equal(response.status, 200);
      const html = await response.text();
      const until = Math.min(cap, now + 180 * day);
      assert.ok(
        html.includes(
          '<time datetime="' + new Date(until).toISOString() + '">',
        ),
      );
      if (until === cap) assert.match(html, /cannot extend/i);
    }
    const form = s.authorizeSwitch(new URL(link));
    now = cap;
    assert.equal(s.setEnabled("demo", false, form), false);
    assert.equal((await fetch(link)).status, 404);
    process.env.VIGLA_SWITCH_MAX_DAYS = "2000";
    const restart = new Store(dir, () => now);
    try {
      assert.equal(restart.authorizeSwitch(new URL(link)), undefined);
    } finally {
      restart.db.close();
    }
    s.retain();
    now += day;
    assert.equal((await post(link)).status, 404);
    assert.equal(s.app(key).enabled, 1);
  });

test("legacy URLs keep the signed first deadline and slide without changing the saved URL", async (t) => {
  let now = start;
  const { s, url, dir } = await setup(t, { now: () => now });
  const old = legacy(s, start + 180 * day);
  const unused = legacy(s, start + 179 * day);
  now += 170 * day;
  assert.equal((await fetch(url + old + "x")).status, 404);
  assert.equal((await post(url + old, "app=missing&state=off")).status, 404);
  assert.equal(s.db.prepare("SELECT count(*) n FROM switch_links").get().n, 0);
  const reopened = new Store(dir, () => now);
  try {
    assert.equal(
      reopened.authorizeSwitch(new URL(old, url)).until,
      start + 180 * day,
    );
  } finally {
    reopened.db.close();
  }
  assert.equal((await fetch(url + old)).status, 200);
  now = start + 179 * day;
  assert.equal((await fetch(url + unused)).status, 404);
  now = start + 340 * day;
  assert.equal((await fetch(url + old)).status, 200);
  s.revokeSwitch();
  assert.equal((await fetch(url + old)).status, 404);
  assert.equal(s.db.prepare("SELECT count(*) n FROM switch_links").get().n, 0);
});

test("upgrading a v1 database preserves generation and fixes the interval at upgrade", (t) => {
  const dir = mkdtempSync("test-results-db-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(dir + "/events.sqlite");
  db.exec(`CREATE TABLE switch_access(id INTEGER PRIMARY KEY CHECK(id=1),generation INTEGER NOT NULL);
    INSERT INTO switch_access VALUES(1,7)`);
  db.close();
  let now = start + 10 * day + 500;
  const s = new Store(dir, () => now);
  const old = new URL(legacy(s, start + 180 * day), "https://example.test");
  assert.equal(
    s.db.prepare("SELECT generation FROM switch_access").get().generation,
    7,
  );
  const short = new URL(legacy(s, now + 1000), old);
  assert.equal(s.authorizeSwitch(short).days, 1);
  s.db.close();
  now = start + 170 * day;
  const after = new Store(dir, () => now);
  try {
    const access = after.authorizeSwitch(old);
    assert.equal(access.until, start + 180 * day);
    assert.equal(access.days, 170);
    assert.equal(after.renewSwitch(access).until, now + 170 * day);
    assert.equal(access.cap, start + (180 - 365 + 1095) * day);
    assert.equal(after.authorizeSwitch(short), undefined);
  } finally {
    after.db.close();
  }
});

test("a stricter cap survives a restart and cannot revive dormant links when raised", async (t) => {
  const previous = process.env;
  process.env = { ...previous, VIGLA_SWITCH_MAX_DAYS: "1095" };
  t.after(() => {
    process.env = previous;
  });
  let now = start;
  const { s, dir, url } = await setup(t, { now: () => now });
  const fresh = new URL(s.switchLink(180), url);
  const old = new URL(legacy(s, start + 365 * day), url);
  process.env.VIGLA_SWITCH_MAX_DAYS = "50";
  const limited = new Store(dir, () => now);
  try {
    for (const link of [fresh, old])
      assert.equal(limited.authorizeSwitch(link).until, start + 50 * day);
  } finally {
    limited.db.close();
  }
  now += 51 * day;
  process.env.VIGLA_SWITCH_MAX_DAYS = "1095";
  const again = new Store(dir, () => now);
  try {
    again.retain();
    for (const link of [fresh, old])
      assert.equal(again.authorizeSwitch(link), undefined);
    assert.equal(
      again.authorizeSwitch(new URL(again.switchLink(180), url)).cap,
      now + 1095 * day,
    );
  } finally {
    again.db.close();
  }
});

test("CLI revoke kills a renewed link after its signed deadline and clears all rows", async (t) => {
  let now = start;
  const ctx = await setup(t, { now: () => now });
  const { s, url, key } = ctx;
  const link = url + s.switchLink(180);
  now += 170 * day;
  assert.equal((await fetch(link)).status, 200);
  now += 170 * day;
  const form = s.authorizeSwitch(new URL(link));
  assert.ok(form);
  await command(ctx, "revoke");
  assert.equal(s.setEnabled("demo", false, form), false);
  assert.equal((await fetch(link)).status, 404);
  assert.equal((await post(link)).status, 404);
  assert.equal(s.app(key).enabled, 1);
  assert.equal(s.db.prepare("SELECT count(*) n FROM switch_links").get().n, 0);
});

test("failed, rate-limited and verification-only requests never extend a link", async (t) => {
  let now = start;
  const { s, url } = await setup(t, { now: () => now, client: 3 });
  const link = url + s.switchLink(180);
  now += 170 * day;
  assert.equal((await fetch(link.replace("days=180", "days=365"))).status, 404);
  assert.equal((await post(link, "app=missing&state=off")).status, 404);
  assert.equal((await post(link, "app=demo")).status, 400);
  assert.equal((await fetch(link, { method: "HEAD" })).status, 405);
  assert.equal((await fetch(link)).status, 429);
  assert.ok(s.authorizeSwitch(new URL(link)));
  assert.equal(
    s.db.prepare("SELECT last_used FROM switch_links").get().last_used,
    null,
  );
  now += 11 * day;
  assert.equal((await fetch(link)).status, 404);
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
  assert.equal(s.db.prepare("SELECT count(*) n FROM switch_links").get().n, 0);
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
    assert.match(message, /180 ημέρες/);
    assert.match(message, /ανανεώνεται κάθε φορά/);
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
  assert.match(last.message, /renews each time you open it.*1 day/);
  assert.equal(
    ctx.s.db
      .prepare("SELECT count(*) n FROM switch_links WHERE last_used IS NULL")
      .get().n,
    1,
  );
});
