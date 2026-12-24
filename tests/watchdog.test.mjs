import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { Watchdog } from "@vigla/watchdog";
import { Alerts, channels, collector } from "@vigla/collector";
import { setup, listen, event } from "./helpers.mjs";
import { randomUUID } from "node:crypto";
async function watch(t) {
  let now = Date.now(),
    received = [];
  const { s, app } = await setup(t, { now: () => now });
  const phone = createServer(async (req, res) => {
    let b = "";
    for await (const chunk of req) b += chunk;
    received.push(JSON.parse(b));
    res.end("{}");
  });
  const address = await listen(phone);
  const routes = channels({ VIGLA_TOPIC: randomUUID(), VIGLA_SERVER: address });
  const server = collector(s, 240, 1200, routes);
  const endpoint = await listen(server),
    port = server.address().port;
  const config = s.enrollment(endpoint);
  // A successful delivery is a prerequisite for a healthy canary.
  const verify = new Alerts(s, routes);
  s.ingest(app, [event("check")]);
  await verify.tick();
  assert.equal(received.length, 1);
  received.length = 0;

  const w = new Watchdog(config, routes);
  t.after(() => {
    server.closeAllConnections();
    server.close();
    phone.closeAllConnections();
    phone.close();
  });
  return {
    s,
    app,
    received,
    server,
    w,
    port,
    config,
    advance: (n) => (now += n),
  };
}
test("T10 real collector stop, two failed rounds, one direct alert and one recovery", async (t) => {
  const { w, received, server, port, config, s } = await watch(t);
  assert.equal(await w.round(), true);
  const id = s.db
    .prepare(
      "select id from events where app='watchdog' and json_extract(body,'$.type')='message'",
    )
    .get().id;
  assert.equal(
    (await fetch(config.endpoint + "/api/v1/canary/" + id)).status,
    403,
  );
  assert.equal(s.db.prepare("select count(*) n from issues").get().n, 1);
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await w.round();
  assert.equal(received.length, 0);
  await w.round();
  await w.round();
  assert.equal(received.length, 1);
  assert.match(received[0].title, /failed/);
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  await w.round();
  await w.round();
  assert.equal(received.length, 2);
  assert.match(received[1].title, /recovered/);
});
test("T11 no watchdog rounds for 15 minutes then return", async (t) => {
  const { s, w, received, advance } = await watch(t);
  await w.round();
  const a = new Alerts(s, { mock: async (n) => received.push(n) });
  advance(899999);
  await a.tick();
  assert.equal(received.length, 0);
  advance(1);
  await a.tick();
  await a.tick();
  assert.equal(received.length, 1);
  assert.match(received[0].title, /watchdog went quiet/);
  await w.round();
  await a.tick();
  assert.match(received[1].title, /watchdog is back/);
});
test("failed channel is visible to canary until retry succeeds", async (t) => {
  const { s, w, app, received, advance } = await watch(t);
  let broken = true;
  const a = new Alerts(s, {
    ntfy: async () => {
      if (broken) throw Error();
    },
  });
  s.ingest(app, [event()]);
  await a.tick();
  assert.equal(await w.round(), false);
  await w.round();
  assert.equal(received.length, 1);
  broken = false;
  advance(11000);
  await a.tick();
  assert.equal(await w.round(), true);
  assert.equal(received.length, 2);
});
test("provision via pipe into an owner-only file", async (t) => {
  const { dir, url } = await setup(t);
  const { execFileSync } = await import("node:child_process");
  const { statSync } = await import("node:fs");
  const env = {
    VIGLA_DATA: dir,
    VIGLA_WATCH_FILE: dir + "/client",
    VIGLA_URL: url,
  };
  const input = execFileSync(
    process.execPath,
    ["apps/collector/dist/index.js", "watchdog", "export"],
    { env },
  );
  execFileSync(process.execPath, ["apps/watchdog/dist/index.js", "install"], {
    input,
    env,
  });
  assert.equal(statSync(env.VIGLA_WATCH_FILE).mode & 0o777, 0o600);
});

test(
  "start.sh finds private enrollment from another directory and sends a real heartbeat",
  {
    skip: process.platform === "win32",
    timeout: 10000,
  },
  async (t) => {
    const { spawn, execFileSync } = await import("node:child_process");
    const { copyFileSync, mkdirSync, statSync } = await import("node:fs");
    const { resolve, dirname } = await import("node:path");
    const { setTimeout: wait } = await import("node:timers/promises");
    const { s, dir, url } = await setup(t);
    const root = resolve(dir, "Vigla test (δοκιμή)");
    const app = root + "/apps/watchdog";
    mkdirSync(app + "/dist", { recursive: true, mode: 0o700 });
    for (const file of ["start.sh", "dist/index.js", "package.json"])
      copyFileSync("apps/watchdog/" + file, app + "/" + file);
    const env = {
      PATH: dirname(process.execPath) + ":/usr/bin:/bin",
      VIGLA_TOPIC: randomUUID(),
      VIGLA_SERVER: url,
    };
    const enrollment = execFileSync(
      process.execPath,
      ["apps/collector/dist/index.js", "watchdog", "export"],
      {
        env: { VIGLA_DATA: dir, VIGLA_URL: url },
      },
    );
    const install = () =>
      execFileSync(
        process.execPath,
        ["apps/watchdog/dist/index.js", "install"],
        {
          env,
          cwd: root,
          input: enrollment,
          stdio: "pipe",
        },
      );
    assert.equal(install().length, 0);
    assert.throws(install);
    assert.equal(statSync(root + "/.watch.json").mode & 0o777, 0o600);
    const child = spawn(app + "/start.sh", [], {
      cwd: resolve(dir),
      env,
      stdio: "ignore",
    });
    const exit = once(child, "exit");
    try {
      const types = () =>
        s.db
          .prepare(
            "SELECT json_extract(body,'$.type') kind FROM events WHERE app='watchdog' ORDER BY kind",
          )
          .all()
          .map((row) => row.kind);
      for (
        let n = 0;
        n < 100 && child.exitCode === null && types().length < 2;
        n++
      )
        await wait(40);
      assert.deepEqual(types(), ["heartbeat", "message"]);
      assert.equal(child.exitCode, null);
    } finally {
      child.kill();
      await exit;
    }
  },
);

test("Windows launcher quotes both paths and starts Node hidden without a shell", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const args = [
    String.raw`C:\Program Files\nodejs\node.exe`,
    String.raw`C:\Users\Δοκιμή\Vigla test\apps\watchdog\dist\index.js`,
  ];
  const calls = [];
  runInNewContext(readFileSync("apps/watchdog/start.js", "utf8"), {
    WScript: { Arguments: { Item: (i) => args[i] } },
    ActiveXObject: function (name) {
      assert.equal(name, "WScript.Shell");
      return { Run: (...args) => calls.push(args) };
    },
  });
  assert.deepEqual(calls, [[`"${args[0]}" "${args[1]}"`, 0, false]]);
});
test("watchdog notices link to the status page and a route that fails keeps the next alert due", async (t) => {
  const { w: probe, config } = await watch(t);
  assert.equal(await probe.round(), true);
  const seen = [],
    lines = [];
  let works = false;
  const w = new Watchdog(
    { ...config, endpoint: "http://127.0.0.1:9" },
    {
      local: async (n) => {
        seen.push(n);
        if (!works) throw Error();
      },
    },
    (line) => lines.push(line),
  );
  await w.round();
  await w.round();
  // The delivery was reported as failed, so the same alert is sent again.
  await w.round();
  assert.equal(seen.length, 2);
  works = true;
  await w.round();
  assert.equal(seen.length, 3);
  await w.round();
  assert.equal(seen.length, 3);
  assert.ok(seen.every((n) => n.click === "http://127.0.0.1:9/status"));
  const page = await fetch(config.endpoint + "/status");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /^text\/html/);
  assert.match(await page.text(), /Vigla is running|Το Vigla λειτουργεί/);
  assert.deepEqual(lines.slice(-3), [
    "alert failed local=sent",
    "check failed 4",
    "check failed 5",
  ]);
});
test("the status page links to the operator's accessibility statement only over https", async (t) => {
  const { config } = await watch(t);
  t.after(() => delete process.env.VIGLA_ACCESSIBILITY_URL);
  const body = async () => (await fetch(config.endpoint + "/status")).text();
  assert.doesNotMatch(await body(), /<footer>/);
  process.env.VIGLA_ACCESSIBILITY_URL = "javascript:alert(1)";
  assert.doesNotMatch(await body(), /<footer>/);
  process.env.VIGLA_ACCESSIBILITY_URL = 'https://example.test/a?"><b>';
  const html = await body();
  assert.match(
    html,
    /<footer><p><a href="https:\/\/example\.test\/a\?%22%3E%3Cb%3E">/,
  );
});
