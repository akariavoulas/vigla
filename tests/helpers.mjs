import { randomUUID } from "node:crypto";
export function event(type = "error") {
  return {
    v: 1,
    event_id: randomUUID(),
    ts: Date.now(),
    release: "r1",
    env: "production",
    platform: "browser",
    sdk: { name: "browser", version: "1.0.0" },
    type,
    error: {
      name: "TypeError",
      message: "Cannot read properties of null",
      frames: [{ file: "/app.js", line: 1, col: 5, fn: "run", in_app: true }],
    },
    breadcrumbs: [],
    context: {
      session: randomUUID(),
      age: 0,
      path: "/checkout",
      route: "",
      language: "en",
      viewport: "small",
      device: "mobile",
      os: "Linux",
      browser: "Chrome 120",
      online: true,
    },
  };
}
import { Store, collector } from "@vigla/collector";
import { mkdtempSync, rmSync } from "node:fs";
import { once } from "node:events";
export const origin = "http://example.test";
export async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
}
export async function setup(t, options = {}) {
  const dir = mkdtempSync("test-results-db-");
  const s = new Store(dir, options.now);
  const key = s.create("demo", options.node ? [] : [origin]);
  const server = collector(s, options.client, options.limit);
  const url = await listen(server);
  t.after(async () => {
    server.closeAllConnections();
    if (server.listening) await new Promise((r) => server.close(r));
    s.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const post = (events = [event()], token = key, o = origin) =>
    fetch(url + "/api/v1/ingest", {
      method: "POST",
      headers: { origin: o },
      body: JSON.stringify({ events, key: token }),
    });
  return { s, key, url, dir, post, server, app: s.app(key) };
}
