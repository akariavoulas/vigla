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
