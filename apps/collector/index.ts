import { upload } from "./maps.js";
import { randomBytes } from "node:crypto";
import { esc, page } from "./page.js";
import { switchCommand, switchPage } from "./switch.js";
export { explain } from "./explain.js";
import { Alerts } from "./alerts.js";
import { channels, type Channels } from "../notify.js";
export { Alerts, channels };
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { pathToFileURL } from "node:url";
import { valid } from "../../packages/core/index.js";
import { same, watcher, Store, zone } from "./store.js";
export { Store } from "./store.js";
const limit = 20 * 32768 + 512;
// A person opens this from an old notification on a phone.
const expired = `<!doctype html><html lang="en"><head><title>Link expired</title><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main><h1>This link has expired</h1><p>Links from an alert open the incident for 24 hours. The incident itself is kept. The collector can print a new link with <code>vigla status</code> and <code>vigla link ID</code>.</p><section lang="el"><h2>Ο σύνδεσμος έληξε</h2><p>Οι σύνδεσμοι των ειδοποιήσεων ισχύουν για 24 ώρες. Το συμβάν δεν έχει χαθεί. Ο συλλέκτης δίνει νέο σύνδεσμο με <code>vigla status</code> και <code>vigla link ID</code>.</p></section></main></body></html>`;
class Gate {
  private counts = new Map<string, number>();
  private window = 0;
  accept(id: string, n: number, max: number, now: number) {
    if (now >= this.window) {
      this.counts.clear();
      this.window = now + 60000;
    }
    const count = this.counts.get(id) || 0;
    if (count + n > max || (!count && this.counts.size >= 10000)) return false;
    this.counts.set(id, count + n);
    return true;
  }
}
async function body(req: IncomingMessage, max: number) {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > max) throw Error();
    parts.push(part);
  }
  return Buffer.concat(parts).toString("utf8");
}
function privatePage(res: ServerResponse, scripts = false) {
  const nonce = randomBytes(16).toString("base64");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    `default-src 'none'; style-src 'nonce-${nonce}'; script-src ${scripts ? `'nonce-${nonce}'` : "'none'"}; frame-ancestors 'none'; form-action 'self'; base-uri 'none'`,
  );
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return nonce;
}
export function collector(
  store: Store,
  perClient = 240,
  perKey = 1200,
  routes?: Channels,
  proxied = process.env.VIGLA_TRUST_PROXY === "1",
) {
  const clients = new Gate(),
    keys = new Gate(),
    switchChecks = new Gate(),
    switches = new Gate();
  // Behind a reverse proxy every visitor has the address of the proxy, and one
  // of them could use up the budget of all. The last entry is the one that the
  // proxy itself wrote. The address stays in memory in both cases.
  function client(req: IncomingMessage) {
    const chain = proxied && req.headers["x-forwarded-for"];
    return (
      (chain && String(chain).split(",").at(-1)!.trim().slice(0, 64)) ||
      req.socket.remoteAddress ||
      ""
    );
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number, obj: unknown = {}) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(obj));
    };
    const url = new URL(req.url || "/", "http://localhost");
    const p = url.pathname;
    if (req.method === "GET" && p.startsWith("/api/v1/canary/")) {
      if (
        !same(
          req.headers.authorization || "",
          "Bearer " + store.sign("watchdog-token", 0),
        )
      )
        return send(403);
      const row = store.db
        .prepare("SELECT body FROM events WHERE app=? AND id=?")
        .get(watcher, p.slice("/api/v1/canary/".length));
      if (!row) return send(404);
      const stored = JSON.parse(String(row.body));
      if (stored.type !== "message") return send(404);
      const names = Object.keys(routes || {});
      const reachable =
        names.length > 0 &&
        names.every(
          (name) =>
            store.db
              .prepare(
                "SELECT ok FROM attempts WHERE channel=? ORDER BY id DESC LIMIT 1",
              )
              .get(name)?.ok === 1,
        );
      return send(200, { event_id: stored.event_id, channels: reachable });
    }
    if (p === "/s") {
      // Bound signature checks too. Never reveal the route for a bad link,
      // including after the unauthenticated budget has been exhausted.
      const visitor = client(req);
      if (!switchChecks.accept(visitor, 1, 240, store.now())) return send(404);
      const access = store.authorizeSwitch(url);
      if (!access) return send(404);
      if (!switches.accept(visitor, 1, Math.min(perClient, 60), store.now()))
        return send(429);
      if (req.method === "GET") {
        const renewed = store.renewSwitch(access);
        if (!renewed) return send(404);
        return res.end(switchPage(store, privatePage(res), renewed));
      }
      if (req.method !== "POST") return send(405);
      if (
        req.headers["content-type"]?.split(";")[0] !==
        "application/x-www-form-urlencoded"
      )
        return send(415);
      if (Number(req.headers["content-length"]) > 256) return send(413);
      const form = new URLSearchParams(await body(req, 256));
      const id = form.get("app"),
        state = form.get("state");
      if (form.size !== 2 || !id || (state !== "on" && state !== "off"))
        return send(400);
      if (!store.setEnabled(id, state === "on", access)) return send(404);
      privatePage(res);
      res.writeHead(303, { Location: "/s" + url.search });
      return res.end();
    }
    const match = p.match(/^\/i\/([a-f0-9-]{36})(?:\/(mute|resolve))?$/);
    if (match) {
      const [, id, action] = match;
      if (!store.authorized(id, url)) {
        res.writeHead(403, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": "default-src 'none'",
        });
        res.end(expired);
        return;
      }
      const issue = store.issue(id);
      if (!issue) return send(404);
      const nonce = privatePage(res, true);
      if (action && req.method === "POST") {
        store.change(id, action === "mute" ? "muted" : "resolved");
        res.writeHead(303, { Location: "/i/" + id + url.search });
        res.end();
        return;
      }
      if (action || req.method !== "GET") return send(405);
      return res.end(page(store, issue, url.search, nonce));
    }
    if (req.method === "GET" && p === "/health") return send(200, { ok: true });
    // The page a person lands on from a watchdog notice. It says nothing
    // about apps or issues, so it needs no signed link.
    if (req.method === "GET" && p === "/status") {
      const nonce = privatePage(res);
      const el = process.env.VIGLA_LANG === "el";
      const title = el ? "Το Vigla λειτουργεί" : "Vigla is running";
      const text = el
        ? "Ο συλλέκτης απαντά κανονικά. Δεν χρειάζεται να κάνεις κάτι."
        : "The collector is answering. There is nothing you need to do.";
      // The operator's own accessibility statement, when there is one.
      let statement = "";
      try {
        const link = new URL(process.env.VIGLA_ACCESSIBILITY_URL || "");
        if (link.protocol === "https:")
          statement = `<footer><p><a href="${esc(link.href)}">${el ? "Δήλωση προσβασιμότητας" : "Accessibility statement"}</a></p></footer>`;
      } catch {}
      return res.end(
        `<!doctype html><html lang="${el ? "el" : "en"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style nonce="${nonce}">body{font:18px/1.5 system-ui,sans-serif;margin:2rem auto;max-width:34rem;padding:0 1rem;color:#16202a;background:#fff}h1{font-size:1.5rem}footer{margin-top:3rem;font-size:1rem}a{color:#0b4f8a}</style><main><h1>${title}</h1><p>${text}</p></main>${statement}</html>`,
      );
    }
    if (
      req.method !== "POST" ||
      !["/api/v1/ingest", "/api/v1/heartbeat"].includes(p)
    )
      return send(404);
    if (!clients.accept(client(req), 1, perClient, store.now()))
      return send(429);
    if (Number(req.headers["content-length"]) > limit) return send(413);
    const data = JSON.parse(await body(req, limit));
    if (
      !data ||
      typeof data.key !== "string" ||
      data.key.length !== 43 ||
      Object.keys(data).length !== 2 ||
      !Array.isArray(data.events) ||
      !data.events.length ||
      data.events.length > 20
    )
      return send(400);
    const app = store.app(data.key);
    if (!app) return send(403);
    const origin = req.headers.origin;
    if (
      app.origins
        ? !origin || !app.origins.split(" ").includes(origin)
        : !!origin
    )
      return send(403);
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    if (!keys.accept(app.id, data.events.length, perKey, store.now()))
      return send(429);
    if (
      !data.events.every(
        (e: unknown) =>
          valid(e) &&
          e.platform === (app.origins ? "browser" : "node") &&
          (e.type === "heartbeat") === p.endsWith("heartbeat"),
      )
    )
      return send(400);
    if (
      app.id === watcher &&
      !data.events.every(
        (e: { type: string; interval?: number }) =>
          e.type === "message" ||
          (e.type === "heartbeat" && e.interval === 300000),
      )
    )
      return send(400);
    if (app.enabled) store.ingest(app, data.events);
    send(200, { enabled: !!app.enabled, sample_rate: 1, max_per_minute: 30 });
  }
  const server = createServer(
    {
      requestTimeout: 10000,
      headersTimeout: 8000,
      connectionsCheckingInterval: 2000,
    },
    (req, res) => {
      handle(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(400);
        res.end();
      });
    },
  );
  let delivery = Promise.resolve();
  if (routes) {
    const alerts = new Alerts(store, routes);
    const poll = setInterval(() => {
      if (!alerts.busy)
        delivery = alerts
          .tick()
          .catch(() => console.warn("Alert dispatch failed"));
    }, 500).unref();
    server.on("close", () => clearInterval(poll));
  }
  server.maxConnections = 256;
  const tidy = (work: () => void) => () => {
    try {
      work();
    } catch {
      console.warn("Retention failed");
    }
  };
  const retain = tidy(() => store.retain());
  // Also at start: a machine that restarts every day never reaches 24 hours.
  retain();
  const timers = [
    setInterval(retain, 86400000).unref(),
    setInterval(
      tidy(() => store.trim()),
      60000,
    ).unref(),
  ];
  server.on("close", () => timers.forEach((t) => clearInterval(t)));
  return Object.assign(server, { drain: () => delivery });
}
export function cli(s: Store, args: string[]) {
  const [command, action, id] = args;
  const flag = (name: string) =>
    args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
  const base = process.env.VIGLA_URL || "http://localhost:3000";
  if (command === "switch")
    return switchCommand(s, action, base, args.slice(2));
  if (command === "sourcemaps" && action === "upload") {
    upload(s.db, flag("--release") || "", args.at(-1)!, flag("--app"));
  } else if (command === "watchdog" && action === "export") {
    if (process.stdout.isTTY) throw Error();
    process.stdout.write(JSON.stringify(s.enrollment(base, flag("--lang"))));
  } else if (command === "test") {
    const app = s.db.prepare("SELECT * FROM apps WHERE id=?").get(action);
    if (!app) throw Error();
    const routes = channels(process.env);
    if (!Object.keys(routes).length) throw Error();
    const id = crypto.randomUUID();
    s.db
      .prepare("INSERT INTO issues VALUES(?,?,?,?,?,1,'open','test')")
      .run(id, action, id, s.now(), s.now());
    s.db
      .prepare("INSERT INTO signals(issue,reason,at) VALUES(?,'test',?)")
      .run(id, s.now());
    console.log("Test queued / Η δοκιμή μπήκε στην ουρά");
  } else if (command === "app" && action === "create") {
    if (id === watcher) throw Error();
    const key = s.create(id, flag("--origin")?.split(","), flag("--lang"));
    console.log(
      "Vigla.init(" +
        JSON.stringify({
          key,
          endpoint: base,
          release: "1",
          env: "production",
        }) +
        ")",
    );
  } else if (command === "app" && action === "list")
    console.table(
      s.db
        .prepare("SELECT id,origins,lang,tz,enabled,messages FROM apps")
        .all(),
    );
  else if (command === "app" && action === "tz") {
    if (
      args.length !== 4 ||
      !s.db.prepare("UPDATE apps SET tz=? WHERE id=?").run(zone(args[3]), id)
        .changes
    )
      throw Error("Expected app tz <id> <zone>");
  } else if (command === "app" && ["off", "on"].includes(action)) {
    if (!s.setEnabled(id, action === "on")) throw Error("Unknown app");
  } else if (
    command === "app" &&
    ["messages-on", "messages-off"].includes(action)
  ) {
    if (
      !s.db
        .prepare("UPDATE apps SET messages=? WHERE id=?")
        .run(Number(action === "messages-on"), id).changes
    )
      throw Error("Unknown app");
  } else if (command === "link") console.log(base + s.link(action));
  else if (command === "status") {
    console.table(
      s.db
        .prepare(
          "SELECT id,app,total,state,release FROM issues ORDER BY last DESC LIMIT 20",
        )
        .all(),
    );
    console.table(
      s.db.prepare("SELECT app,at,interval,quiet FROM beats").all(),
    );
    if (
      s.db.prepare("SELECT name FROM sqlite_master WHERE name='attempts'").get()
    )
      console.table(
        s.db
          .prepare(
            "SELECT channel,at,ok FROM attempts ORDER BY id DESC LIMIT 20",
          )
          .all(),
      );
    console.table(
      s.db.prepare("SELECT app,count(*) events FROM events GROUP BY app").all(),
    );
  } else
    throw Error(
      "Expected serve, app create/list/tz/on/off, switch, status or link",
    );
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const s = new Store();
    if (process.argv[2] === "serve") {
      const routes = channels(process.env);
      if (!Object.keys(routes).length)
        console.warn(
          "No alert channel is configured, so no alert can be sent / Δεν έχει οριστεί κανάλι, άρα δεν φεύγει καμία ειδοποίηση",
        );
      const service = collector(s, 240, 1200, routes);
      service.listen(Number(process.env.PORT || 3000), "0.0.0.0");
      process.once("SIGTERM", () =>
        service.close(() => void service.drain().then(() => s.db.close())),
      );
    } else await cli(s, process.argv.slice(2));
  } catch {
    console.error("Command failed. Check arguments and data directory.");
    process.exitCode = 1;
  }
}
