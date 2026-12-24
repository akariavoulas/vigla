import { test, expect } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { collector, Store, channels } from "@vigla/collector";
import { listen } from "../tests/helpers.mjs";
import { demo } from "../examples/demo-site/server.mjs";
const buttons = ["throw", "reject", "request", "resource", "check"];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let dir,
  s,
  site,
  receiver,
  phone,
  config,
  url,
  seen,
  sent,
  errors,
  consoleErrors,
  attempts,
  mode;
test.beforeEach(async ({ page }) => {
  dir = mkdtempSync("test-results-db-");
  s = new Store(dir);
  seen = [];
  sent = [];
  errors = [];
  consoleErrors = [];
  attempts = [];
  mode = "";
  phone = createServer(async (req, res) => {
    let b = "";
    for await (const c of req) b += c;
    seen.push(JSON.parse(b));
    res.end('{"code":200}');
  });
  const dest = await listen(phone);
  config = { test: true };
  site = demo(config);
  url = await listen(site);
  const key = s.create("demo", [url]);
  receiver = collector(
    s,
    240,
    1200,
    channels({
      VIGLA_PHONE: "both",
      VIGLA_SERVER: dest,
      VIGLA_TOPIC: randomUUID(),
      VIGLA_BARK_SERVER: dest,
      VIGLA_BARK_KEY: randomUUID(),
    }),
  );
  config.options = {
    key,
    endpoint: await listen(receiver),
    release: "demo",
    env: "production",
  };
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/")) {
      attempts.push(Date.now());
      sent.push(req.postData());
    }
  });
});
test.afterEach(async () => {
  for (const server of [site, receiver, phone]) {
    server.closeAllConnections();
    if (server.listening) await new Promise((r) => server.close(r));
    await server.drain?.();
  }
  s.db.close();
  rmSync(dir, { recursive: true, force: true });
});
function rows(table) {
  return s.db.prepare("select * from " + table).all();
}
async function load(page) {
  const start = Date.now();
  await page.goto(url + "/?secret=hidden#frag");
  expect(Date.now() - start).toBeLessThan(3000);
}
async function host(page) {
  await page.click("#count");
  await expect(page.locator("#number")).toHaveText("1");
  await page.fill("#entry", "works");
  await page.click("form button");
  await expect(page.locator("#saved")).toBeVisible();
  expect(errors.filter((e) => !/null|timeout/i.test(e))).toEqual([]);
  // Native CSP and network diagnostics cannot be suppressed by JavaScript.
  expect(
    consoleErrors.filter(
      (e) =>
        !/load|network|blocked|policy|fetch|connection|resource|refused|access.control|origin|content security|timeout|properties of null|503|404|cors/i.test(
          e,
        ),
    ),
  ).toEqual([]);
}
async function press(page, n = 1) {
  await page.evaluate(
    ({ buttons, n }) => {
      for (let i = 0; i < n; i++)
        for (const id of buttons) document.getElementById(id).click();
    },
    { buttons, n },
  );
}
test("T1 one event, issue and alert per phone per button", async ({ page }) => {
  config.test = false;
  await load(page);
  for (const b of buttons) await page.click("#" + b);
  await expect.poll(() => seen.length).toBe(10);
  await wait(150);
  expect(rows("events")).toHaveLength(5);
  expect(rows("issues")).toHaveLength(5);
  const causes = [
    "Missing value",
    "Timed out",
    "Server failed",
    "File missing",
    "Check failed",
  ];
  for (const cause of causes)
    expect(
      seen.filter((n) => (n.message || n.body).includes(cause)),
    ).toHaveLength(2);
  expect(seen).toHaveLength(10);
  await host(page);
});
test("T2 unreachable, 500 button presses and backoff", async ({ page }) => {
  receiver.close();
  await load(page);
  await press(page, 100);
  await expect
    .poll(() => attempts.length, { timeout: 6500 })
    .toBeGreaterThanOrEqual(2);
  await host(page);
  const stats = await page.evaluate(() => window.stats());
  expect(stats.queue).toBeLessThanOrEqual(30);
  expect(stats.crumbs).toBeLessThanOrEqual(30);
  expect(stats.seen).toBeLessThanOrEqual(512);
  expect(stats.dropped).toBeGreaterThan(0);
  expect(attempts.length).toBeGreaterThanOrEqual(2);
  expect(attempts.length).toBeLessThanOrEqual(3);
  expect(attempts[1] - attempts[0]).toBeGreaterThan(850);
});
for (const kind of ["30s", "500", "rubbish", "huge", "cut"])
  test("T3 hostile collector " + kind, async ({ page }) => {
    const bad = createServer((req, res) => {
      res.setHeader("Access-Control-Allow-Origin", url);
      if (kind === "30s") setTimeout(() => res.end(), 30000).unref();
      if (kind === "500") {
        res.statusCode = 500;
        res.end();
      }
      if (kind === "rubbish") res.end("not json");
      if (kind === "huge") res.end(" ".repeat(2 ** 21));
      if (kind === "cut") {
        res.write('{"enabled":');
        setImmediate(() => res.destroy());
      }
    });
    config.options.endpoint = await listen(bad);
    try {
      await load(page);
      await press(page);
      await wait(kind === "30s" ? 3300 : 250);
      await host(page);
      expect(attempts.length).toBeGreaterThan(0);
      expect(attempts.length).toBeLessThanOrEqual(2);
      expect((await page.evaluate(() => window.stats())).queue).toBeGreaterThan(
        0,
      );
    } finally {
      bad.closeAllConnections();
      bad.close();
    }
  });
test("T4 ten thousand throws, one issue and one alert per channel", async ({
  page,
}) => {
  await load(page);
  const elapsed = await page.evaluate(() => {
    const start = performance.now();
    for (let n = 0; n < 10000; n++)
      try {
        throw new Error("network failed");
      } catch (error) {
        window.dispatchEvent(new ErrorEvent("error", { error }));
      }
    return performance.now() - start;
  });
  expect(elapsed).toBeLessThan(1000);
  await expect.poll(() => seen.length).toBe(2);
  expect(rows("events")).toHaveLength(3);
  expect(rows("issues")).toHaveLength(1);
  expect(sent.flatMap((x) => JSON.parse(x).events).length).toBeLessThanOrEqual(
    30,
  );
  await host(page);
});
test("T5 injected failures, hostile values and existing handlers", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.calls = 0;
    window.onerror = () => {
      window.calls++;
    };
  });
  await load(page);
  await page.evaluate(() => {
    for (let i = 0; i < 50; i++) window.fault();
    Vigla.capture(
      new Proxy(
        {},
        {
          getOwnPropertyDescriptor() {
            throw Error();
          },
        },
      ),
    );
    const circular = {
      toString() {
        throw Error();
      },
    };
    circular.self = circular;
    Vigla.capture(circular);
    Vigla.check("test", async () => {
      throw Error();
    });
    document.getElementById("throw").click();
    window.onerror = () => {
      window.calls += 2;
    };
    document.getElementById("throw").click();
  });
  await expect.poll(() => rows("events").length).toBeGreaterThan(2);
  expect(
    rows("events").filter((r) => JSON.parse(r.body).type === "sdk_error"),
  ).toHaveLength(1);
  expect(await page.evaluate(() => window.calls)).toBe(3);
  await host(page);
});
test("T6 form privacy on the wire and in every stored row", async ({
  page,
}) => {
  const values = [
    "someone@invalid.test",
    "+30 210 1234567",
    "4111111111111111",
    "Μαρία Παράδειγμα",
  ];
  await load(page);
  await page.fill("#entry", values.join(" "));
  await page.click("form button");
  await page.evaluate((v) => {
    Vigla.capture(new Error(v));
  }, values.join(" "));
  await press(page);
  await expect.poll(() => rows("events").length).toBeGreaterThanOrEqual(6);
  const dump = JSON.stringify(
    s.db
      .prepare("select name from sqlite_master where type='table'")
      .all()
      .map((r) => rows(r.name)),
  );
  for (const val of [...values, "private=yes", "secret=hidden", "frag"]) {
    expect(sent.join("")).not.toContain(val);
    expect(dump).not.toContain(val);
  }
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  expect(await page.context().cookies()).toEqual([]);
  await host(page);
});
for (const blocked of ["csp", "blocker"])
  test("T7 " + blocked, async ({ page }) => {
    config.csp = blocked === "csp";
    if (!config.csp)
      await page.route("**/api/v1/**", (r) => r.abort("blockedbyclient"));
    await load(page);
    await press(page);
    await wait(1250);
    await host(page);
    expect(attempts.length).toBeLessThanOrEqual(2);
    expect(rows("events")).toHaveLength(0);
  });
test("T12 admin off stops a running browser", async ({ page }) => {
  await load(page);
  execFileSync(
    process.execPath,
    ["apps/collector/dist/index.js", "app", "off", "demo"],
    { env: { ...process.env, VIGLA_DATA: dir } },
  );
  await page.click("#throw");
  await expect
    .poll(() => page.evaluate(() => window.stats().disabled))
    .toBe(true);
  await press(page);
  await wait(250);
  expect(attempts.length).toBe(1);
  expect(rows("events")).toHaveLength(0);
  await host(page);
});
test("unique storm drops oldest first and enforces rolling send limit", async ({
  page,
}) => {
  await load(page);
  const burst = () => {
    for (let i = 0; i < 60; i++) Vigla.capture({ name: "Failure" + i });
  };
  await page.evaluate(burst);
  await expect
    .poll(() => sent.flatMap((x) => JSON.parse(x).events).length)
    .toBe(30);
  expect(JSON.parse(sent[0]).events[0].error.name).toBe("Failure30");
  await wait(1050);
  await page.evaluate(burst);
  await wait(200);
  expect(sent.flatMap((x) => JSON.parse(x).events).length).toBe(30);
  expect((await page.evaluate(() => window.stats())).queue).toBe(30);
  await host(page);
});
test("XHR, navigation, console and click metadata without text or query", async ({
  page,
}) => {
  await load(page);
  const status = await page.evaluate(async () => {
    history.pushState({}, "", "/next?private=yes");
    console.error("fixture diagnostic");
    document.getElementById("count").click();
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/bad?private=yes");
    const result = new Promise((r) => (xhr.onloadend = () => r(xhr.status)));
    xhr.send("sensitive body");
    return result;
  });
  expect(status).toBe(503);
  await expect.poll(() => rows("events").length).toBe(1);
  const b = JSON.parse(rows("events")[0].body).breadcrumbs;
  expect(b.map((x) => x.cat)).toEqual([
    "nav",
    "nav",
    "console",
    "click",
    "net",
  ]);
  expect(b.at(-1).data).toMatchObject({
    method: "POST",
    path: "/bad",
    status: "503",
  });
  expect(sent.join("")).not.toMatch(/sensitive|private|fixture diagnostic/);
});
test("incident mobile layout, localization and WCAG A/AA axe scan", async ({
  browser,
}) => {
  const { default: axe } = await import("axe-core");
  const { event } = await import("../tests/helpers.mjs");
  const ctx = await browser.newContext({
    bypassCSP: true,
    viewport: { width: 360, height: 780 },
  });
  const p = await ctx.newPage();
  const e = event();
  e.context.path = "/<script>window.injected=true</script>";
  s.ingest(s.app(config.options.key), [e]);
  const link = config.options.endpoint + s.link(rows("issues")[0].id);
  for (const lang of ["en", "el"]) {
    s.db.prepare("UPDATE apps SET lang=?").run(lang);
    await p.goto(link);
    await expect(p.locator("html")).toHaveAttribute("lang", lang);
    expect(await p.evaluate(() => window.injected)).toBeUndefined();
    expect(
      await p.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
    await p.addScriptTag({ content: axe.source });
    const violations = await p.evaluate(async () =>
      (
        await axe.run({ runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] })
      ).violations.map((v) => v.id),
    );
    expect(violations).toEqual([]);
  }
  await p.getByRole("button", { name: "Το διόρθωσα" }).click();
  await expect(p.locator("strong")).toHaveText("Διορθώθηκε");
  await ctx.close();
});
test("minified demo maps back to the real source in both phone alerts", async ({
  page,
}) => {
  execFileSync(
    process.execPath,
    [
      "apps/collector/dist/index.js",
      "sourcemaps",
      "upload",
      "--release",
      "demo",
      "examples/demo-site/dist",
    ],
    { env: { ...process.env, VIGLA_DATA: dir } },
  );
  await load(page);
  await page.click("#throw");
  await expect.poll(() => seen.length).toBe(2);
  const frame = JSON.parse(rows("events")[0].body).error.frames[0];
  expect(frame.file).toBe("index.ts");
  expect(frame.line).toBeGreaterThan(1);
  for (const n of seen) expect(n.message || n.body).toContain("index.ts");
});
test("opt-in IndexedDB replays without persisting the session identifier", async ({
  page,
}) => {
  config.options.persist = true;
  // Refused by the server until the next page has loaded. Leaving makes one last
  // attempt, which the browser no longer shows to page.route, and that would
  // deliver the event before the stored copy is needed.
  let blocked = true;
  const [handle] = receiver.listeners("request");
  receiver.removeAllListeners("request");
  receiver.on("request", (req, res) =>
    blocked ? req.socket.destroy() : handle(req, res),
  );
  await load(page);
  await page.click("#check");
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  const prev = JSON.parse(sent[0]).events[0];
  await expect
    .poll(() =>
      page.evaluate(
        (key) =>
          new Promise((resolve) => {
            const op = indexedDB.open("vigla-" + key);
            op.onsuccess = () => {
              const db = op.result;
              if (!db.objectStoreNames.length) {
                db.close();
                resolve(null);
                return;
              }
              const q = db.transaction("events").objectStore("events").get(1);
              q.onsuccess = () => {
                db.close();
                resolve(q.result?.[0]?.context.session);
              };
            };
          }),
        config.options.key,
      ),
    )
    .toBe("");
  await page.reload();
  blocked = false;
  await expect.poll(() => rows("events").length).toBe(1);
  const after = JSON.parse(rows("events")[0].body);
  expect(after.event_id).toBe(prev.event_id);
  expect(after.context.session).not.toBe(prev.context.session);
});
test("unavailable APIs and bad input preserve behavior", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "ReadableStream", { value: undefined }),
  );
  await load(page);
  await page.evaluate(() => {
    Vigla.init(null);
    Vigla.init(
      new Proxy(
        {},
        {
          get() {
            throw Error();
          },
        },
      ),
    );
    Vigla.check("unavailable", () => false);
  });
  await host(page);
  expect(sent).toHaveLength(0);
});
test("fetch failure reaches the host and recorder with no recursive delivery", async ({
  page,
}) => {
  await page.route("**/offline*", (r) => r.abort());
  await load(page);
  expect(
    await page.evaluate(() =>
      fetch("/offline?q=hidden").then(
        () => false,
        (err) => err instanceof TypeError,
      ),
    ),
  ).toBe(true);
  await expect.poll(() => rows("events").length).toBe(1);
  expect(JSON.parse(rows("events")[0].body).type).toBe("http");
  expect(sent.join("")).not.toContain("hidden");
  await host(page);
});

test("check names and every incident time with and without scripts under CSP", async ({
  page,
  browser,
}) => {
  const name = "Καλάθι (α, β): [σύνολο] / pay";
  s.db.exec("UPDATE apps SET tz='Europe/Athens'");
  await load(page);
  await page.click("#count");
  await page.evaluate((name) => Vigla.check(name, () => false), name);
  await expect.poll(() => rows("issues").length).toBe(1);
  const [issue] = rows("issues");
  const link = config.options.endpoint + s.link(issue.id);
  const crumbs = s.latest(issue.id).breadcrumbs;
  expect(crumbs.length).toBeGreaterThan(0);
  for (const javaScriptEnabled of [false, true]) {
    const ctx = await browser.newContext({
      javaScriptEnabled,
      timezoneId: "America/New_York",
    });
    const p = await ctx.newPage();
    await p.goto(link);
    await expect(p.locator("p")).toContainText(name);
    const times = p.locator("time");
    const instants = [issue.first, ...crumbs.map((b) => b.ts), issue.first];
    await expect(times).toHaveCount(instants.length);
    for (const [index, at] of instants.entries()) {
      await expect(times.nth(index)).toHaveAttribute(
        "datetime",
        new Date(at).toISOString(),
      );
      const clock = new Intl.DateTimeFormat("en", {
        timeZone: javaScriptEnabled ? "America/New_York" : "Europe/Athens",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }).format(at);
      await expect(times.nth(index)).toContainText(clock);
      await expect(times.nth(index)).toHaveText(
        javaScriptEnabled ? /E[DS]T|GMT[-−][45]/ : /GMT\+[23]/,
      );
    }
    await ctx.close();
  }
});

test("T12 a signed phone form stops only its app on the next request under strict CSP", async ({
  page,
  browser,
}) => {
  await load(page);
  const other = s.create("other");
  const phone = await browser.newPage({
    viewport: { width: 320, height: 720 },
    javaScriptEnabled: false,
  });
  const link = config.options.endpoint + s.switchLink();
  expect((await phone.goto(link + "x")).status()).toBe(404);
  await expect(phone.getByRole("button")).toHaveCount(0);
  expect((await phone.goto(link)).status()).toBe(200);
  await expect(phone.getByRole("button")).toHaveCount(2);
  const demo = phone.getByRole("listitem").filter({ hasText: "demo" });
  await expect(demo.locator("strong")).toHaveText("On");
  await demo.getByRole("button", { name: "Turn off demo" }).click();
  await expect(demo.locator("strong")).toHaveText("Off");
  await page.click("#throw");
  await expect
    .poll(() => page.evaluate(() => window.stats().disabled))
    .toBe(true);
  await press(page);
  await wait(250);
  expect(attempts.length).toBe(1);
  expect(rows("events")).toHaveLength(0);
  expect(s.app(other).enabled).toBe(1);
  await demo.getByRole("button", { name: "Turn on demo" }).click();
  await expect(demo.locator("strong")).toHaveText("On");
  expect(await page.evaluate(() => window.stats().disabled)).toBe(true);
  await host(page);
  await phone.close();
});

test("switch resists stored script and attribute injection and passes mobile axe in both languages", async ({
  browser,
}) => {
  const { default: axe } = await import("axe-core");
  const previous = process.env.VIGLA_LANG;
  const attack = '"><script>window.injected=true</script>&';
  s.create("bad");
  s.db.prepare("UPDATE apps SET id=? WHERE id='bad'").run(attack);
  s.create("x".repeat(48));
  s.enrollment(config.options.endpoint);
  const p = await browser.newPage({
    bypassCSP: true,
    viewport: { width: 320, height: 720 },
  });
  try {
    for (const lang of ["en", "el"]) {
      if (lang === "en") delete process.env.VIGLA_LANG;
      else process.env.VIGLA_LANG = lang;
      const link = new URL(s.switchLink(180), config.options.endpoint);
      const before = Date.now();
      await p.goto(link.href);
      await expect(p.locator("html")).toHaveAttribute("lang", lang);
      const until = new Date(await p.locator("time").getAttribute("datetime"));
      const opened = until.getTime() - 180 * 86400000;
      expect(opened).toBeGreaterThanOrEqual(before);
      expect(opened).toBeLessThanOrEqual(Date.now());
      await expect(p.locator("main")).toContainText(
        lang === "el"
          ? /ανανεώνεται κάθε φορά.*180 ημέρες/
          : /renews each time you open it.*180 days/,
      );
      const date = new Intl.DateTimeFormat(lang, {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: s.ownerZone,
      }).format(until);
      await expect(p.locator("time")).toHaveAttribute(
        "datetime",
        until.toISOString(),
      );
      await expect(p.locator("time")).toContainText(date);
      await expect(p.locator("time")).toContainText(s.ownerZone);
      await expect(p.locator("main")).toContainText("vigla switch revoke");
      await expect(p.locator("main")).toContainText(
        lang === "el" ? "αρχική οθόνη" : "Home Screen",
      );
      await expect(p.locator("h2").filter({ hasText: attack })).toHaveCount(1);
      expect(await p.evaluate(() => window.injected)).toBeUndefined();
      await expect(p.locator("script")).toHaveCount(0);
      expect(
        await p.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(320);
      const buttons = p.getByRole("button");
      await expect(buttons).toHaveCount(4);
      for (const button of await buttons.all()) {
        const { height, width } = await button.boundingBox();
        expect(Math.min(height, width)).toBeGreaterThanOrEqual(44);
      }
      await p.addScriptTag({ content: axe.source });
      expect(
        await p.evaluate(async () =>
          (
            await axe.run({
              runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
            })
          ).violations.map((v) => v.id),
        ),
      ).toEqual([]);
      if (lang === "el") {
        await p.getByRole("button", { name: "Απενεργοποίηση demo" }).click();
        await expect(
          p.getByRole("listitem").filter({ hasText: "demo" }).locator("strong"),
        ).toHaveText("Ανενεργή");
      }
    }
  } finally {
    if (previous === undefined) delete process.env.VIGLA_LANG;
    else process.env.VIGLA_LANG = previous;
    await p.close();
  }
});
