import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { channels, Alerts } from "@vigla/collector";
import { setup, event, listen } from "./helpers.mjs";
test("Alektor info bodies on both fake phones and webhook", async (t) => {
  const seen = {};
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    seen[req.url] = JSON.parse(raw);
    res.end('{"code":200}');
  });
  const url = await listen(server);
  t.after(() => server.close());
  const topic = randomUUID(),
    device_key = randomUUID();
  const routes = channels({
    ALEKTOR_PHONE: "both",
    VIGLA_TOPIC: topic,
    ALEKTOR_BARK_KEY: device_key,
    ALEKTOR_BARK_SERVER: url,
    ALEKTOR_SERVER: url,
    VIGLA_WEBHOOK: url + "/hook",
  });
  const n = { title: "Test", message: "Review", click: url + "/i/test" };
  await Promise.all(Object.values(routes).map((send) => send(n)));
  assert.deepEqual(seen["/"], {
    ...n,
    topic,
    priority: 4,
    tags: ["bell"],
    actions: [{ action: "view", label: "Open", url: n.click }],
  });
  const id = seen["/push"].id;
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.deepEqual(seen["/push"], {
    device_key,
    title: n.title,
    body: n.message,
    url: n.click,
    group: "Alektor",
    level: "active",
    id,
  });
  assert.deepEqual(seen["/hook"], n);
});
test("rate limit, deferred summary, backoff and attempts", async (t) => {
  let clock = Date.now();
  const { s, app } = await setup(t, { now: () => clock });
  const seen = [];
  let fail = true;
  const alerts = new Alerts(s, {
    mock: async (n) => {
      if (fail) {
        fail = false;
        throw Error();
      }
      seen.push(n);
    },
  });
  for (let i = 0; i < 9; i++) {
    const e = event();
    e.error.name = "Failure" + i;
    s.ingest(app, [e]);
  }
  await alerts.tick();
  await alerts.tick();
  assert.equal(seen.length, 5);
  clock += 10000;
  await alerts.tick();
  assert.equal(seen.length, 6);
  assert.equal(
    s.db.prepare("SELECT count(*) n FROM attempts WHERE ok=0").get().n,
    1,
  );
  clock += 3600000;
  await alerts.tick();
  await alerts.tick();
  assert.equal(seen.length, 7);
  assert.match(seen.at(-1).title, /waiting 3/);
});
test("notify at 1, 10, 100 and 1000 only", async (t) => {
  const { s, app } = await setup(t);
  s.ingest(
    app,
    Array.from({ length: 1001 }, () => event()),
  );
  assert.equal(s.db.prepare("SELECT count(*) n FROM signals").get().n, 4);
});
test("local Alektor receives discrete arguments without a shell", async (t) => {
  const { dir } = await setup(t);
  const { writeFileSync } = await import("node:fs");
  writeFileSync(
    dir + "/alektor",
    '#!/bin/sh\n[ "$#" = 8 ] && [ "$1" = notify ] && [ "$2" = "Some message" ] && [ "$3" = --event ] && [ "$4" = info ] && [ "$5" = --title ] && [ "$6" = Test ] && [ "$7" = --url ] && [ "$8" = "http://localhost/" ]\n',
    { mode: 0o700 },
  );
  const { resolve } = await import("node:path");
  await channels({ PATH: resolve(dir) }).local({
    title: "Test",
    message: "Some message",
    click: "http://localhost/",
  });
});
