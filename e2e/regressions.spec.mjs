// Regressions found in review, see docs/REVIEW-REPORT.md. They failed on the
// first build, except three guards: ten thousand uncaught errors, broken
// primitives, and leaving a page that has no referrer policy.
import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { Store, collector, Alerts } from "@vigla/collector";
import { listen } from "../tests/helpers.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let dir, s, site, receiver, url, received, hang, extra;
test.beforeEach(async () => {
  dir = mkdtempSync("test-results-db-");
  s = new Store(dir);
  received = [];
  hang = false;
  extra = "";
  let options;
  site = createServer((req, res) => {
    const path = req.url.split("?")[0];
    if (path === "/recorder.js") {
      res.setHeader("content-type", "text/javascript");
      return res.end(readFileSync("packages/browser/dist/recorder.js"));
    }
    if (path === "/analytics") {
      received.push(path);
      return res.end();
    }
    if (path === "/slow") return setTimeout(() => res.end("ok"), 4000).unref();
    if (path === "/drop") return req.socket.destroy();
    if (path.startsWith("/bad/") || path.startsWith("/gone/")) {
      res.statusCode = path.startsWith("/bad/") ? 503 : 404;
      return res.end();
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    if (path === "/next") return res.end("<!doctype html><p>next</p>");
    res.end(`<!doctype html><html><head><meta charset="utf-8">${extra}</head><body>
 <form id="outer" style="padding:30px"><input name="id"><input name="getAttribute"></form>
 <button id="b" data-vigla-name="checkout">Buy</button>
 <script src="/recorder.js"></script><script>Vigla.init(${JSON.stringify(options)})</script></body></html>`);
  });
  url = await listen(site);
  receiver = collector(s);
  const [handle] = receiver.listeners("request");
  receiver.removeAllListeners("request");
  receiver.on("request", (req, res) => {
    if (hang) req.resume();
    else handle(req, res);
  });
  options = {
    key: s.create("demo", [url]),
    endpoint: await listen(receiver),
    release: "r1",
    env: "production",
  };
});
test.afterEach(async () => {
  for (const server of [site, receiver]) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
  s.db.close();
  rmSync(dir, { recursive: true, force: true });
});
const events = () =>
  s.db
    .prepare("SELECT body FROM events ORDER BY rowid")
    .all()
    .map((r) => JSON.parse(r.body));
const issues = () => s.db.prepare("SELECT * FROM issues ORDER BY rowid").all();
const text = (i) => new Alerts(s, {}).notice(issues()[i], "new").message;

test("a hanging collector leaves the host its own keepalive budget", async ({
  page,
}) => {
  hang = true;
  await page.goto(url);
  const host = await page.evaluate(async () => {
    for (let i = 0; i < 30; i++) document.getElementById("b").click();
    for (let i = 0; i < 20; i++)
      Vigla.capture({ name: "Failure" + i, message: "offline" });
    await new Promise((r) => setTimeout(r, 200));
    const body = "h".repeat(30000);
    return [
      navigator.sendBeacon("/analytics", body),
      await fetch("/analytics", { method: "POST", body, keepalive: true }).then(
        (r) => r.ok,
        () => false,
      ),
    ];
  });
  expect(host).toEqual([true, true]);
  await expect.poll(() => received.length).toBe(2);
});

for (const policy of ["no-referrer", ""])
  test(
    "the last failure before leaving arrives, policy " + policy,
    async ({ page }) => {
      if (policy) extra = `<meta name="referrer" content="${policy}">`;
      await page.goto(url);
      await page.evaluate(() => {
        setTimeout(() => {
          Vigla.capture(new Error("timeout"));
          location.href = "/next";
        });
      });
      await expect.poll(() => events().length).toBe(1);
    },
  );

test("cancelled requests and requests cut by leaving are not failures", async ({
  page,
}) => {
  await page.goto(url);
  expect(
    await page.evaluate(async () => {
      const stop = new AbortController();
      const result = fetch("/slow", { signal: stop.signal }).catch(
        (e) => e.name,
      );
      stop.abort();
      const xhr = new XMLHttpRequest();
      xhr.open("GET", "/slow");
      xhr.send();
      setTimeout(() => xhr.abort(), 30);
      return result;
    }),
  ).toBe("AbortError");
  await wait(500);
  await page.evaluate(() => {
    fetch("/slow").catch(() => {});
    const xhr = new XMLHttpRequest();
    xhr.open("GET", "/slow");
    xhr.send();
    setTimeout(() => (location.href = "/next"), 50);
  });
  await page.waitForURL("**/next");
  await wait(500);
  expect(events()).toEqual([]);
});

test("one failed request that nobody catches is one event, with its address", async ({
  page,
}) => {
  await page.goto(url);
  const seen = await page.evaluate(
    () =>
      new Promise((r) => {
        addEventListener("unhandledrejection", (e) => r(e.reason.name));
        fetch("/drop?private=yes");
      }),
  );
  expect(seen).toBe("TypeError");
  await expect.poll(() => events().length).toBe(1);
  await wait(300);
  expect(events().map((e) => e.type)).toEqual(["http"]);
  expect(text(0)).toContain("/drop\n");
});

test("different requests and files that fail are different issues", async ({
  page,
}) => {
  await page.goto(url);
  await page.evaluate(async () => {
    for (const path of ["pay/17", "pay/18", "avatar"])
      await fetch("/bad/" + path);
    for (const name of ["a.js", "b.js"]) {
      const script = document.createElement("script");
      script.src = "/gone/" + name;
      document.head.append(script);
    }
    const image = new Image();
    image.src = "data:image/png;base64,c2Vuc2l0aXZl/UGljdHVyZQ";
    document.body.append(image);
  });
  await expect.poll(() => events().length).toBe(6);
  expect(issues()).toHaveLength(5);
  const all = issues().map((_, i) => text(i));
  for (const place of [
    "/bad/pay/18",
    "/bad/avatar",
    "/gone/a.js",
    "/gone/b.js",
  ])
    expect(all.filter((x) => x.includes(place + "\n"))).toHaveLength(1);
  expect(JSON.stringify(events())).not.toMatch(/c2Vuc2l0|UGljdHV/);
});

test("real errors of this browser reach the right rule", async ({ page }) => {
  await page.goto(url);
  const causes = {
    "Save failed": () => localStorage.setItem("k", "x".repeat(2e7)),
    "Unreadable data": () => JSON.parse("<html>"),
    "Missing value": () => null.name,
    "Too many steps": () => {
      (function again() {
        again();
      })();
    },
    "Part of the app is missing": () => notDefinedAnywhere(),
  };
  let n = 0;
  for (const [what, cause] of Object.entries(causes)) {
    await page.evaluate(`setTimeout(${cause})`);
    await expect.poll(() => events().length, what).toBe(++n);
    expect(text(n - 1)).toContain(what);
  }
});

test("Greek page: a useful Greek alert and nothing personal on the wire", async ({
  page,
}) => {
  s.db.exec("UPDATE apps SET lang='el'");
  const sent = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/")) sent.push(r.postData());
  });
  await page.goto(url + "/πελάτες/Μαρία-Παπαδοπούλου?q=μυστικό");
  await page.evaluate(() => {
    const button = document.getElementById("b");
    button.id = "κουμπί-Μαρία";
    button.setAttribute("data-vigla-name", "Μαρία");
    button.click();
    setTimeout(() => {
      throw new Error(
        "Αποτυχία σύνδεσης για Μαρία Παπαδοπούλου, Νικολάου 5, 6946000000",
      );
    });
    Vigla.check("Σύνολο δελτίου", () => false);
  });
  await expect.poll(() => events().length).toBe(2);
  const all = [0, 1].map(text).sort();
  expect(all[0]).toMatch(/^Αποτυχία ελέγχου · Σύνολο δελτίου\n/);
  expect(all[1]).toMatch(/^Η σύνδεση απέτυχε · /);
  for (const x of all) expect(x).toContain("Μένει σε σένα:");
  const dump = sent.join("") + JSON.stringify([events(), issues()]);
  expect(dump).not.toMatch(/Μαρ|Παπαδ|Νικολ|6946|μυστικ|πελάτ|%CE%9C|%CF%80/i);
});

test("a form with a field named id is not a fault of the recorder", async ({
  page,
}) => {
  await page.goto(url);
  // Playwright's own click needs the attribute functions that this form hides.
  await page.mouse.click(15, 15);
  await page.evaluate(() => Vigla.capture(new Error("timeout")));
  await expect.poll(() => events().length).toBe(1);
  const [e] = events();
  expect(e.type).toBe("error");
  expect(e.breadcrumbs.at(-1).data).toMatchObject({ tag: "form", id: "outer" });
});

test("ten thousand uncaught errors all reach the host", async ({ page }) => {
  extra = "<script>seen=0;onerror=()=>{seen++}</script>";
  await page.goto(url);
  expect(
    await page.evaluate(async () => {
      const { port1, port2 } = new MessageChannel();
      let n = 0;
      await new Promise((done) => {
        port1.onmessage = () => {
          if (++n < 10000) port2.postMessage(0);
          else setTimeout(done);
          throw new Error("network failed");
        };
        port2.postMessage(0);
      });
      return seen;
    }),
  ).toBe(10000);
  await expect.poll(() => events().length).toBe(3);
  expect(issues()).toHaveLength(1);
});

test("the host works when everything the recorder uses is broken", async ({
  page,
}) => {
  await page.goto(url);
  const result = await page.evaluate(async () => {
    const leaks = [];
    addEventListener("error", (e) => leaks.push(String(e.message)));
    addEventListener("unhandledrejection", (e) => leaks.push(String(e.reason)));
    const broken = [
      [crypto, "randomUUID"],
      [JSON, "stringify"],
      [Date, "now"],
      [Math, "random"],
      [Map.prototype, "get"],
      [Array.prototype, "push"],
      [String.prototype, "replace"],
      [String.prototype, "normalize"],
      [RegExp.prototype, "test"],
      [TextEncoder.prototype, "encode"],
      [Element.prototype, "getAttribute"],
      [WeakSet.prototype, "add"],
      [window, "setTimeout"],
      [window, "AbortController"],
      [window, "URL"],
    ];
    const pause = setTimeout.bind(window);
    const results = [];
    for (const [target, key] of broken) {
      const original = target[key];
      let status, moved, error;
      target[key] = () => {
        throw Error("broken " + key);
      };
      try {
        Vigla.capture(new Error("timeout"));
        Vigla.check("Total", () => false);
        document.getElementById("b").click();
        history.pushState({}, "", "/moved");
        moved = location.pathname;
        console.error("host message");
        status = (await fetch("/bad/x")).status;
      } catch (e) {
        error = String(e);
      }
      target[key] = original;
      history.replaceState({}, "", "/");
      results.push([key, moved, status, error]);
    }
    await new Promise((r) => pause(r, 100));
    return {
      leaks,
      wrong: results.filter((r) => r[3] || r[2] !== 503 || r[1] !== "/moved"),
    };
  });
  expect(result).toEqual({ leaks: [], wrong: [] });
});
