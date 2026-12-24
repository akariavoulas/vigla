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
