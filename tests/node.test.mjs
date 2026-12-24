import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { Alerts } from "@vigla/collector";
import { setup } from "./helpers.mjs";
function start(mode, ctx) {
  const child = spawn(process.execPath, ["tests/process.mjs", mode], {
    env: {
      ...process.env,
      RECORD: ctx
        ? JSON.stringify({
            endpoint: ctx.url,
            key: ctx.key,
            heartbeat: ["beat", "exit"].includes(mode),
            interval: 2000,
            env: "production",
            release: "demo",
          })
        : "",
    },
  });
  let err = "",
    out = "";
  child.stderr.on("data", (x) => (err += x));
  child.stdout.on("data", (x) => (out += x));
  return {
    child,
    done: once(child, "close").then(([code]) => ({ code, err, out })),
  };
}
async function until(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await wait(30);
  }
  assert.fail("Timed out");
}
const events = (s) =>
  s.db
    .prepare("select body from events")
    .all()
    .map((r) => JSON.parse(r.body));
for (const mode of ["crash", "reject", "handled"])
  test("T8 identical stderr and exit " + mode, async (t) => {
    const ctx = await setup(t, { node: true });
    const baseline = await start(mode).done;
    const withRecorder = await start(mode, ctx).done;
    assert.equal(baseline.code, mode === "handled" ? 0 : 1);
    assert.deepEqual(withRecorder, baseline);
    await until(() => events(ctx.s).length);
    // Before Node 26 a throw at the top level of a module is itself reported
    // as an unhandled rejection by Node.
    const older = Number(process.versions.node.split(".")[0]) < 26;
    assert.equal(
      events(ctx.s)[0].type,
      mode === "reject" || older ? "unhandledrejection" : "error",
    );
  });
test("unref heartbeat does not prevent exit", { timeout: 2500 }, async (t) => {
  const ctx = await setup(t, { node: true });
  assert.equal((await start("exit", ctx).done).code, 0);
});
test("hostile objects, invalid init and asynchronous checks", async (t) => {
  const ctx = await setup(t, { node: true });
  assert.deepEqual(await start("hostile", ctx).done, {
    code: 0,
    out: "",
    err: "",
  });
  // The two hostile objects are failures of the host and are reported as such.
  // They used to appear as one fault of the recorder, and the host's were lost.
  assert.deepEqual(
    events(ctx.s).map((e) => e.type),
    ["error", "error", "check", "check"],
  );
});
test("T9 stopped and restarted process with accelerated collector time", async (t) => {
  let clock = Date.now();
  const ctx = await setup(t, { node: true, now: () => clock }),
    titles = [];
  const a = new Alerts(ctx.s, { fake: async (n) => titles.push(n.title) });
  async function run(n) {
    const { child, done } = start("beat", ctx);
    try {
      await until(() => events(ctx.s).length === n);
    } finally {
      child.kill();
      await done;
    }
  }
  await run(1);
  clock += 63999;
  await a.tick();
  assert.equal(titles.length, 0);
  clock++;
  await a.tick();
  await a.tick();
  assert.equal(titles.length, 1);
  assert.match(titles[0], /went quiet/);
  await run(2);
  await a.tick();
  assert.equal(titles.length, 2);
  assert.match(titles[1], /back/);
});
test("T12 CLI switch stops Node after one request", async (t) => {
  const ctx = await setup(t, { node: true });
  let requests = 0;
  ctx.server.on("request", () => requests++);
  execFileSync(
    process.execPath,
    ["apps/collector/dist/index.js", "app", "off", "demo"],
    { env: { ...process.env, VIGLA_DATA: ctx.dir } },
  );
  assert.equal((await start("off", ctx).done).code, 0);
  assert.equal(requests, 1);
  assert.equal(events(ctx.s).length, 0);
});
test("Node persistence removes session IDs and restores once", async (t) => {
  const ctx = await setup(t, { node: true });
  const { readFileSync } = await import("node:fs");
  const name = ctx.dir + "/" + ctx.key + ".json";
  const record = (mode) =>
    spawn(process.execPath, [
      "--input-type=module",
      "-e",
      `
 import * as v from '@vigla/node'
 v.init(${JSON.stringify({ endpoint: ctx.url, key: ctx.key, env: "production", release: "demo", persist: true, directory: ctx.dir })})
 ${mode === "capture" ? "setTimeout(()=>v.capture(Error('timeout')),80)" : ""}
 setTimeout(()=>{},500)
 `,
    ]);
  const port = ctx.server.address().port;
  await new Promise((r) => ctx.server.close(r));
  assert.equal((await once(record("capture"), "close"))[0], 0);
  const [saved] = JSON.parse(readFileSync(name, "utf8"));
  assert.equal(saved.context.session, "");
  ctx.server.listen(port, "127.0.0.1");
  await once(ctx.server, "listening");
  assert.equal((await once(record("restore"), "close"))[0], 0);
  assert.equal(events(ctx.s).length, 1);
  assert.equal(events(ctx.s)[0].event_id, saved.event_id);
  assert.deepEqual(JSON.parse(readFileSync(name, "utf8")), []);
});
