// Regressions found in review, see docs/REVIEW-REPORT.md. They failed on the
// first build, except four guards: the parsing speed, the host rejection
// handler, the hostile collectors under Node, and the validity of all output.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { clean, fingerprint, valid } from "@vigla/core";
import { Alerts, Store, channels, collector, explain } from "@vigla/collector";
import { Watchdog } from "@vigla/watchdog";
import { event, listen, setup } from "./helpers.mjs";
import { describe, session } from "../dist/packages/core/session.js";

const day = 86400000;
const file = (name) => {
  const e = event();
  e.error.frames[0].file = name;
  return clean(e).error.frames[0].file;
};
const page = (path) => {
  const e = event();
  e.context.path = path;
  return clean(e).context.path;
};
const failure = (message, more = {}) => {
  const e = event(more.type);
  e.error.message = message;
  Object.assign(e.error, more.error);
  Object.assign(e.error.frames[0], more.frame);
  return e;
};
const signature = (e) => fingerprint(clean(e), "app");

// ---- What reaches the developer

test("ordinary file and page paths stay readable", () => {
  for (const f of [
    "/srv/app/services/orders.js",
    "/usr/src/app/dist/services/payments.js",
    "/static/js/main.0123456789abcdef0123.js",
    "/_next/static/chunks/pages/checkout-1a2b3c4d5e6f7a8b.js",
  ])
    assert.equal(file(f), f);
  assert.equal(
    file("/home/jane/projects/shop/server/index.js"),
    "/home/~/projects/shop/server/index.js",
  );
  for (const p of ["/checkout/payment/confirm", "/products/summer-collection"])
    assert.equal(page(p), p);
});

test("a very long path keeps its file name and stays within the limit", () => {
  const e = event();
  e.error.frames[0].file = "/ab c".repeat(99) + "/" + "x".repeat(90) + ".js";
  const cleaned = clean(e);
  assert.ok(valid(cleaned));
  assert.match(cleaned.error.frames[0].file, /\/x{90}\.js$/);
});

test("keys and names inside a path are still removed", () => {
  assert.equal(page("/reset/Ab3dE9fGh1JkLmN0pQrStU"), "/reset/~");
  assert.equal(page("/reset/" + "k".repeat(24)), "/reset/~");
  assert.equal(
    page("/customers/Maria-Papadopoulou/orders"),
    "/customers/~/orders",
  );
  assert.equal(page("/call/6946000000"), "/call/~");
  assert.equal(page("/u/%CE%9C%CE%B1%CF%81%CE%AF%CE%B1"), "/u/~");
  for (const name of [
    "6946000000",
    "GR1601101250000000012300695",
    "eyJhbGc.eyJz",
  ])
    assert.doesNotMatch(file("/a/" + name + ".js"), /694|GR16|eyJ/);
  assert.equal(file("/a/person@domain.test.js"), "/a/~");
  assert.equal(file("/a/Μαρία.js"), "/a/~.js");
});

test("methods, constructors and long identifiers keep their names", () => {
  for (const fn of [
    "Order.pay",
    "new Order",
    "Object.<anonymous>",
    "handlePaymentConfirmationSubmit",
  ])
    assert.equal(clean(failure("x", { frame: { fn } })).error.frames[0].fn, fn);
  assert.equal(
    clean(failure("x", { error: { name: "PrismaClientKnownRequestError" } }))
      .error.name,
    "PrismaClientKnownRequestError",
  );
  assert.equal(
    clean(failure("x", { frame: { fn: "Μαρία Παράδειγμα" } })).error.frames[0]
      .fn,
    "~",
  );
});

test("async frames, constructors and paths with spaces are read from a stack", async () => {
  class Order {
    async pay() {
      await null;
      throw new Error("x");
    }
  }
  async function outer() {
    await new Order().pay();
  }
  const err = await outer().catch((e) => e);
  assert.deepEqual(
    describe(err)
      .frames.slice(0, 2)
      .map((f) => f.fn),
    ["Order.pay", "outer"],
  );
  err.stack =
    "Error: x\n    at pay (C:\\Program Files (x86)\\My App\\a.js:10:5)\n    at new Order (/srv/my app/b.js:3:1)\nrun/<@https://host.test/c.js:1:2";
  assert.deepEqual(
    describe(err).frames.map((f) => [f.fn, f.file]),
    [
      ["pay", "C:\\Program Files (x86)\\My App\\a.js"],
      ["new Order", "/srv/my app/b.js"],
      ["run", "/c.js"],
    ],
  );
});

test("a hostile stack getter does not lose the error", () => {
  const err = new Error("timeout");
  Object.defineProperty(err, "stack", {
    get() {
      throw Error();
    },
  });
  assert.match(describe(err).message, /timeout/);
  assert.deepEqual(describe(err).frames, []);
});

test("stack parsing stays fast on adversarial lines", () => {
  const err = new Error("x");
  err.stack = ("at " + " (/".repeat(330) + ":1:x\n").repeat(20);
  const started = performance.now();
  for (let i = 0; i < 60; i++) describe(err);
  assert.ok(performance.now() - started < 500);
});

test("Greek checks and checks with spaces are separate issues", () => {
  const names = ["Σύνολο δελτίου", "Υπόλοιπο πελάτη", "Cart total", "Cart tax"];
  const events = names.map((name) =>
    failure("check failed", { type: "check", error: { name } }),
  );
  assert.deepEqual(
    events.map((e) => clean(e).error.name),
    names,
  );
  assert.ok(events.every((e) => valid(clean(clean(e)))));
  assert.equal(new Set(events.map(signature)).size, 4);
  for (const name of ["person@domain.test", "call 6946000000"])
    assert.doesNotMatch(
      clean(failure("x", { type: "check", error: { name } })).error.name,
      /person|694/,
    );
});

test("Greek errors get a cause, and no Greek text leaves the device", () => {
  const cases = [
    ["Αποτυχία σύνδεσης με τη βάση δεδομένων", "Connection failed"],
    ["Έληξε ο χρόνος αναμονής", "Timed out"],
    ["Δεν έχεις άδεια πρόσβασης", "Access denied"],
    ["Το αρχείο δεν βρέθηκε", "File unavailable"],
    ["Σφάλμα δικτύου", "Request failed"],
    ["Μη έγκυρο πιστοποιητικό", "Secure connection failed"],
  ];
  for (const [message, what] of cases) {
    const e = clean(failure(message));
    assert.equal(explain(e, false).what, what, message);
    assert.match(e.error.message, /^[ -~]+$/);
  }
  const personal = clean(
    failure(
      "Η Μαρία Παπαδοπούλου, Νικολάου 5, δεν βρέθηκε. Κάλεσε τον Γιώργο.",
    ),
  );
  assert.equal(personal.error.message, "not found");
});

test("unrecognized failures in one function are told apart by their place", () => {
  const a = failure("Coupon mismatch"),
    b = failure("Άλλο πρόβλημα", { frame: { line: 90 } });
  assert.notEqual(signature(a), signature(b));
  // A recognized message still groups across releases, as section 7.4 asks.
  assert.equal(
    signature(failure("timeout")),
    signature(failure("timeout", { frame: { line: 90 } })),
  );
});

test("failed requests are grouped by endpoint, not by record", () => {
  const at = (path) =>
    signature(
      failure("server 503", {
        type: "http",
        error: { name: "HTTP" },
        frame: { file: path, fn: "GET", line: 0, col: 0 },
      }),
    );
  assert.equal(at("/api/orders/17"), at("/api/orders/18"));
  assert.notEqual(at("/api/orders/17"), at("/api/avatar/17"));
});

test("real errors of this runtime reach the right rule", async (t) => {
  const catching = async (f) => {
    try {
      await f();
    } catch (e) {
      return e;
    }
    assert.fail("Expected a failure");
  };
  const busy = createServer();
  const hanging = await listen(busy),
    { port } = new URL(hanging);
  t.after(() => {
    busy.closeAllConnections();
    busy.close();
  });
  const gone = createServer();
  const closed = await listen(gone);
  await new Promise((r) => gone.close(r));
  const { createRequire } = await import("node:module");
  const cases = [
    ["Connection refused", () => fetch(closed)],
    ["Timed out", () => fetch(hanging, { signal: AbortSignal.timeout(50) })],
    [
      "Save failed",
      () => {
        throw new DOMException("Full.", "QuotaExceededError");
      },
    ],
    [
      "Access denied",
      () => {
        throw new DOMException("No.", "NotAllowedError");
      },
    ],
    ["File unavailable", () => readFileSync("/no/such/file")],
    ["Part missing", () => createRequire(import.meta.url)("no-such-module")],
    ["Unreadable data", () => JSON.parse("<html>")],
    ["Missing value", () => null.x],
    ["Action unavailable", () => ({}).run()],
    ["Part of the app is missing", () => notDefinedAnywhere()],
    [
      "Too many steps",
      () => {
        (function f() {
          f();
        })();
      },
    ],
    [
      "Start failed",
      async () => {
        const s = createServer();
        s.listen(port, "127.0.0.1");
        const [e] = await once(s, "error");
        throw e;
      },
    ],
  ];
  for (const [what, f] of cases) {
    const e = event();
    const err = await catching(f);
    Object.assign(e.error, describe(err));
    assert.equal(explain(clean(e), false).what, what, err.message);
  }
});

// ---- Never harm the host

const sdk = JSON.stringify(resolve("packages/node/dist/index.js"));
async function run(ctx, code, options = {}) {
  const init = {
    key: ctx?.key,
    endpoint: options.endpoint || ctx?.url,
    release: "r1",
    env: "production",
    ...options.init,
  };
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      (ctx
        ? `import * as V from ${sdk};${options.before || ""};V.init(${JSON.stringify(init)});`
        : "const V={capture(){},check(){}};") + code,
    ],
    { env: { ...process.env, ...options.env } },
  );
  let out = "";
  child.stdout.on("data", (x) => (out += x));
  child.stderr.on("data", (x) => (out += x));
  const [exit] = await once(child, "close");
  return { exit, out };
}
const stored = (s) =>
  s.db
    .prepare("SELECT body FROM events ORDER BY rowid")
    .all()
    .map((r) => JSON.parse(r.body));
async function until(f) {
  for (let i = 0; i < 100 && !f(); i++) await wait(30);
  assert.ok(f(), "Timed out");
}

test("a packaged app is never started again by its own crash", async (t) => {
  const ctx = await setup(t, { node: true });
  const app = resolve(ctx.dir, "myapp"),
    log = resolve(ctx.dir, "launches");
  writeFileSync(app, `#!/bin/sh\necho started >> '${log}'\n`, { mode: 0o700 });
  // Electron and single-file executables: execPath is the application.
  const before = `Object.defineProperty(process,"execPath",{value:${JSON.stringify(app)}})`;
  assert.equal(
    (await run(ctx, `throw new Error("timeout")`, { before })).exit,
    1,
  );
  await wait(400);
  assert.equal(existsSync(log), false);
  // With the disk queue the record is not lost: the next start delivers it.
  const persist = { init: { persist: true, directory: ctx.dir } };
  await run(ctx, `setTimeout(()=>{throw new Error("timeout")},150)`, {
    before,
    ...persist,
  });
  assert.equal(existsSync(log), false);
  assert.equal(stored(ctx.s).length, 0);
  await run(ctx, `setTimeout(()=>{},500)`, persist);
  assert.equal(stored(ctx.s).length, 1);
});

test("a process started by the recorder does not record", async (t) => {
  const ctx = await setup(t, { node: true });
  await run(ctx, `V.capture(new Error("timeout"));setTimeout(()=>{},300)`, {
    env: { VIGLA_SENDER: "1" },
  });
  assert.equal(stored(ctx.s).length, 0);
});

for (const [label, code, type = "error"] of [
  [
    "host handler that exits",
    `process.on("uncaughtException",e=>{console.error(e.message);process.exit(3)});setTimeout(()=>{throw new Error("timeout")},10)`,
  ],
  ["capture, then a normal end", `V.capture(new Error("timeout"))`],
  [
    "capture, then process.exit",
    `V.capture(new Error("timeout"));process.exit(4)`,
  ],
  [
    "host rejection handler that exits",
    `process.on("unhandledRejection",e=>{console.error(e.message);process.exit(5)});Promise.reject(new Error("timeout"))`,
    "unhandledrejection",
  ],
])
  test("delivered and unchanged for the host: " + label, async (t) => {
    const ctx = await setup(t, { node: true });
    const baseline = await run(null, code);
    assert.deepEqual(await run(ctx, code), baseline);
    await until(() => stored(ctx.s).length);
    assert.equal(stored(ctx.s)[0].type, type);
  });

test("listening beside a host rejection handler never replaces the default", async (t) => {
  const ctx = await setup(t, { node: true });
  for (const code of [
    `const h=()=>console.log("host");process.on("unhandledRejection",h);process.off("unhandledRejection",h);Promise.reject(new Error("timeout"));setTimeout(()=>console.log("alive"),100)`,
    `process.once("unhandledRejection",()=>console.log("host"));Promise.reject(new Error("timeout"));setTimeout(()=>Promise.reject(new Error("offline")),50);setTimeout(()=>console.log("alive"),150)`,
  ]) {
    const baseline = await run(null, code);
    assert.equal(baseline.exit, 1);
    const actual = await run(ctx, code);
    assert.equal(actual.exit, 1);
    assert.doesNotMatch(actual.out, /^alive$/m);
    assert.equal(/^host$/m.test(actual.out), /^host$/m.test(baseline.out));
  }
});

test("the crash itself is sent after 25 other failures and during backoff", async (t) => {
  const ctx = await setup(t, { node: true });
  const crash = `const c=new Error("timeout");c.name="TheCrash";throw c`;
  await run(
    ctx,
    `for(let i=0;i<25;i++){const e=new Error("offline");e.name="Failure"+i;V.capture(e)};${crash}`,
  );
  await until(() => stored(ctx.s).some((e) => e.error.name === "TheCrash"));
  let down = true;
  const received = [];
  const flaky = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    if (down) {
      down = false;
      res.statusCode = 500;
    } else received.push(...JSON.parse(raw).events);
    res.end("{}");
  });
  const endpoint = await listen(flaky);
  t.after(() => flaky.close());
  await run(
    ctx,
    `V.capture(new Error("offline"));setTimeout(()=>{${crash}},400)`,
    {
      endpoint,
    },
  );
  await until(() => received.some((e) => e.error.name === "TheCrash"));
});

test("Node host is unaffected by a hostile collector", async (t) => {
  const code = `for(const k of ["warning","unhandledRejection","uncaughtException"])process.on(k,e=>console.log("LEAK",k,e));let i=0;const t=setInterval(()=>{const e=new Error("offline");e.name="F"+i;V.capture(e);if(++i===20){clearInterval(t);console.log("done")}},30)`;
  for (const kind of ["hang", "500", "rubbish", "huge", "cut"]) {
    let requests = 0;
    const bad = createServer((req, res) => {
      requests++;
      req.resume();
      if (kind === "500") res.writeHead(500).end();
      if (kind === "rubbish") res.end("not json");
      if (kind === "huge") res.end(" ".repeat(2 ** 21));
      if (kind === "cut") {
        res.write('{"enabled":');
        setImmediate(() => res.destroy());
      }
    });
    const endpoint = await listen(bad);
    const started = Date.now();
    assert.deepEqual(
      await run({ key: "a".repeat(43) }, code, { endpoint }),
      { exit: 0, out: "done\n" },
      kind,
    );
    assert.ok(Date.now() - started < 2500, kind);
    assert.ok(requests >= 1 && requests <= 3, kind);
    bad.closeAllConnections();
    bad.close();
  }
});

test("heartbeats of a long outage do not push failures out of the queue", () => {
  const s = session(
    { key: "k", endpoint: "http://localhost", release: "r", env: "e" },
    "node",
    () => ({}),
    async () => {
      throw Error();
    },
    () => {},
  );
  s.capture(new Error("timeout"));
  for (let i = 0; i < 40; i++)
    s.record("heartbeat", "Heartbeat", "", [], 300000);
  assert.equal(s.stats().queue, 2);
});

test("a check that returns a foreign promise is understood", async () => {
  const s = session(
    { key: "k", endpoint: "http://localhost", release: "r", env: "e" },
    "node",
    () => ({}),
    () => new Promise(() => {}),
    () => {},
  );
  s.check("Total", () => ({ then: (ok) => ok(false) }));
  assert.equal(s.stats().queue, 1);
});

// ---- Collector

test("source maps work with the hashed names of common bundlers", async (t) => {
  const { s, dir, app } = await setup(t);
  mkdirSync(dir + "/maps");
  const name = "main.0123456789abcdef0123.js";
  writeFileSync(
    dir + "/maps/" + name + ".map",
    JSON.stringify({
      version: 3,
      sources: ["pay.ts"],
      names: [],
      mappings: "AAAA",
    }),
  );
  execFileSync(
    process.execPath,
    [
      "apps/collector/dist/index.js",
      "sourcemaps",
      "upload",
      "--release",
      "r1",
      dir + "/maps",
    ],
    { env: { ...process.env, VIGLA_DATA: dir } },
  );
  // Exactly what a recorder sends: scrubbed once on the device.
  s.ingest(app, [
    clean(
      failure("timeout", { frame: { file: "/_next/static/chunks/" + name } }),
    ),
  ]);
  assert.equal(stored(s)[0].error.frames[0].file, "pay.ts");
});

test("the alert names the check, the request and the file, and fits Alektor", async (t) => {
  const { s, app } = await setup(t);
  const alerts = new Alerts(s, {});
  const text = (e, reason = "new") => {
    s.ingest(app, [e]);
    const { issue } = s.db
      .prepare("SELECT issue FROM events WHERE id=?")
      .get(e.event_id);
    return alerts.notice(s.issue(issue), reason);
  };
  for (const lang of ["en", "el"]) {
    s.db.prepare("UPDATE apps SET lang=?").run(lang);
    assert.match(
      text(
        failure("check failed", {
          type: "check",
          error: { name: "Σύνολο δελτίου" },
        }),
      ).message,
      /Σύνολο δελτίου/,
    );
    const address = { fn: "GET", line: 0, col: 0 };
    assert.match(
      text(
        failure("server 503", {
          type: "http",
          error: { name: "HTTP" },
          frame: { file: "/api/orders", ...address },
        }),
      ).message,
      /\/api\/orders\n/,
    );
    assert.match(
      text(
        failure("resource load failed", {
          type: "resource",
          error: { name: "SCRIPT" },
          frame: { file: "/js/pay.js", ...address },
        }),
      ).message,
      /\/js\/pay\.js\n/,
    );
    // Alektor cuts a message at 300 characters, and "Your move" is at the end.
    const long = failure("eaddrinuse");
    long.context.path =
      "/category/another-category/and-a-very-long/address-for/one-page";
    assert.ok(text(long).message.length <= 300);
  }
  s.db.exec("UPDATE apps SET lang='en'");
  const e = event();
  assert.match(text(e, "threshold").title, /· 1 times$/);
});

test("a restart of the collector does not accuse the apps of silence", async (t) => {
  let clock = Date.now();
  const { dir, s } = await setup(t, { now: () => clock });
  s.beat("demo", 300000);
  clock += 20 * 60000;
  const again = new Store(dir, () => clock);
  t.after(() => again.db.close());
  const signals = () =>
    again.db.prepare("SELECT count(*) n FROM signals").get().n;
  again.quiet();
  assert.equal(signals(), 0);
  clock += 11 * 60000;
  again.quiet();
  assert.equal(signals(), 1);
});

test("old events are removed at start, not only after 24 hours of uptime", async (t) => {
  let clock = Date.now();
  const { s, app } = await setup(t, { now: () => clock });
  s.ingest(app, [event()]);
  clock += 31 * day;
  const server = collector(s);
  await listen(server);
  server.close();
  assert.equal(stored(s).length, 0);
});

test("a flood through a public key cannot fill the disk", async (t) => {
  let clock = Date.now();
  const { s, app } = await setup(t, { now: () => clock });
  for (let i = 0; i < 30; i++) {
    clock++;
    s.ingest(app, [failure("offline", { error: { name: "Flood" + i } })]);
  }
  s.beat("demo", 300000);
  s.trim(10, 5);
  assert.equal(stored(s).length, 10);
  assert.equal(stored(s).at(-1).error.name, "Flood29");
  assert.equal(s.db.prepare("SELECT count(*) n FROM issues").get().n, 5);
});

test("one visitor behind the proxy cannot use up the budget of the others", async (t) => {
  const { s, key } = await setup(t);
  const server = collector(s, 3, 1200, undefined, true);
  const url = await listen(server);
  t.after(() => server.close());
  const send = (address, body) =>
    fetch(url + "/api/v1/ingest", {
      method: "POST",
      headers: {
        origin: "http://example.test",
        "x-forwarded-for": address,
      },
      body,
    }).then((r) => r.status);
  for (let i = 0; i < 4; i++) await send("9.9.9.9", "{");
  assert.equal(await send("9.9.9.9", "{"), 429);
  // The client can prepend entries. Only the last one is from the proxy.
  assert.equal(await send("1.1.1.1, 9.9.9.9", "{"), 429);
  assert.equal(
    await send("8.8.8.8", JSON.stringify({ key, events: [event()] })),
    200,
  );
  for (const table of ["events", "issues", "apps"])
    assert.doesNotMatch(
      JSON.stringify(s.db.prepare("SELECT * FROM " + table).all()),
      /9\.9\.9\.9|8\.8\.8\.8/,
    );
});

test("an expired link explains itself in both languages", async (t) => {
  const { s, app, url } = await setup(t);
  s.ingest(app, [event()]);
  const { id } = s.db.prepare("SELECT id FROM issues").get();
  const r = await fetch(url + s.link(id, s.now() - 1));
  assert.equal(r.status, 403);
  assert.match(r.headers.get("content-type"), /html/);
  const html = await r.text();
  assert.match(html, /This link has expired/);
  assert.match(html, /Ο σύνδεσμος έληξε/);
});

test("forty days without incidents are not a failure of the channel", async (t) => {
  let clock = Date.now();
  const { s, app } = await setup(t, { now: () => clock });
  const routes = { ntfy: async () => {} };
  const server = collector(s, 1e6, 1e6, routes);
  const url = await listen(server);
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const alerts = new Alerts(s, routes);
  const direct = [];
  const w = new Watchdog(s.enrollment(url), {
    ntfy: async (n) => direct.push(n),
  });
  s.ingest(app, [event()]);
  await alerts.tick();
  for (let d = 0; d < 40; d++) {
    for (let h = 0; h < 24 * 5; h++) {
      clock += 720000;
      s.beat("watchdog", 300000);
    }
    await alerts.tick();
    assert.equal(await w.round(), true, "day " + (d + 1));
  }
  assert.equal(direct.length, 0);
});

test("an alert survives an hour without the phone service", async (t) => {
  let clock = Date.now(),
    up = false;
  const { s, app } = await setup(t, { now: () => clock });
  const seen = [];
  const alerts = new Alerts(s, {
    ntfy: async (n) => {
      if (!up) throw Error();
      seen.push(n);
    },
  });
  s.ingest(app, [event()]);
  for (let i = 0; i < 180; i++) {
    if (i === 60) up = true;
    await alerts.tick();
    clock += 60000;
  }
  assert.equal(seen.length, 1);
});

test("Alektor installed by npm is found on Windows", async (t) => {
  const { dir } = await setup(t);
  const root = resolve(dir);
  mkdirSync(root + "/node_modules/alektor/bin", { recursive: true });
  writeFileSync(root + "/alektor.cmd", "@echo off\r\n");
  const script = root + "/node_modules/alektor/bin/alektor.js";
  writeFileSync(
    script,
    `require("fs").writeFileSync(${JSON.stringify(root + "/args")},JSON.stringify(process.argv.slice(2)))`,
  );
  for (const f of [root + "/alektor.cmd", script]) chmodSync(f, 0o700);
  // Windows spells the variable "Path", and a copy of process.env keeps that.
  const { local } = channels({ Path: root }, "win32");
  await local({ title: "T", message: "M & x", click: "https://host/" });
  assert.deepEqual(JSON.parse(readFileSync(root + "/args", "utf8")), [
    "notify",
    "M & x",
    "--event",
    "info",
    "--title",
    "T",
    "--url",
    "https://host/",
  ]);
});

test("whatever the recorder produces, the collector accepts", () => {
  // One refused event would hold back its whole batch at every retry.
  const parts = [
    "a",
    "Z9",
    "/",
    "\\",
    ".js",
    "ω",
    "Μαρία",
    "é",
    "😀",
    "\ud800",
    " ",
    "@",
    "%41",
    "?",
    "7",
    "~",
    '"',
    "\n",
    "<",
    "node_modules",
    "C:\\Users\\",
    "/home/",
  ];
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const text = () =>
    Array.from(
      { length: random(4) ? random(12) : random(900) },
      () => parts[random(parts.length)],
    ).join("");
  for (let round = 0; round < 400; round++) {
    let body;
    const s = session(
      {
        key: "k",
        endpoint: "http://localhost",
        release: text().slice(0, 64),
        env: text().slice(0, 64),
        route: text().slice(0, 64),
      },
      random(2) ? "node" : "browser",
      () => ({ path: text(), language: text(), browser: text(), os: text() }),
      (_, sent) => {
        body = sent;
        return new Promise(() => {});
      },
      (f) => setImmediate(f),
    );
    for (let i = 0; i < 31; i++)
      s.crumb("click", text(), {
        tag: text(),
        id: text(),
        path: text(),
        status: text(),
      });
    const err = new Error(text());
    err.name = text();
    err.stack = Array.from(
      { length: 8 },
      () => `    at ${text()} (/${text()}:${random(99)}:1)`,
    ).join("\n");
    s.capture(err);
    s.check(text(), () => false);
    s.record("resource", text(), text(), [
      { file: "/" + text(), fn: text(), line: 0, col: 0, in_app: true },
    ]);
    s.flush(async (_, sent) => {
      body = sent;
      return {};
    });
    const { events } = JSON.parse(body);
    assert.equal(events.length, 3);
    for (const e of events)
      assert.ok(valid(e), JSON.stringify(e).slice(0, 2000));
    s.disable();
  }
});
