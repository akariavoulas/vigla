import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { channels, type Channels } from "../notify.js";
import type { EventV1 } from "../../packages/core/index.js";
type Settings = { endpoint: string; key: string; token: string; lang?: string };
export class Watchdog {
  private failures = 0;
  private warned = false;
  private running = false;
  private session = randomUUID();
  constructor(
    private config: Settings,
    private routes: Channels,
    private log: (line: string) => void = () => {},
  ) {
    const u = new URL(config.endpoint);
    if (
      u.origin !== config.endpoint ||
      !(
        u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname))
      ) ||
      !config.token ||
      !config.key
    )
      throw Error("Invalid settings");
  }
  private async request(path: string, e?: EventV1) {
    const r = await fetch(this.config.endpoint + path, {
      method: e ? "POST" : "GET",
      headers: path.includes("canary")
        ? { Authorization: "Bearer " + this.config.token }
        : {},
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      body: e
        ? JSON.stringify({ key: this.config.key, events: [e] })
        : undefined,
    });
    if (!r.ok || !r.body) {
      await r.body?.cancel();
      throw Error();
    }
    const reader = r.body.getReader();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text);
      if (text.length + value.length > 4096) {
        await reader.cancel();
        throw Error();
      }
      text += Buffer.from(value).toString();
    }
  }
  async round() {
    if (this.running) return;
    this.running = true;
    try {
      const e: EventV1 = {
        v: 1,
        type: "message",
        platform: "node",
        event_id: randomUUID(),
        ts: Date.now(),
        sdk: { name: "watchdog", version: "1.0.0" },
        env: "production",
        release: "1",
        error: { name: "Canary", message: "", frames: [] },
        breadcrumbs: [],
        context: {
          session: this.session,
          age: 0,
          path: "",
          route: "",
          language: "",
          viewport: "",
          device: "server",
          os: "",
          browser: "",
          online: true,
        },
      };
      const probe = async () => {
        if ((await this.request("/health")).ok !== true) throw Error();
        if (!(await this.request("/api/v1/ingest", e)).enabled) throw Error();
        const result = await this.request("/api/v1/canary/" + e.event_id);
        if (result.event_id !== e.event_id || result.channels !== true)
          throw Error();
      };
      const beat = async () => {
        const r = await this.request("/api/v1/heartbeat", {
          ...e,
          event_id: randomUUID(),
          type: "heartbeat",
          interval: 300000,
        });
        if (!r.enabled) throw Error();
      };
      const ok = (await Promise.allSettled([probe(), beat()])).every(
        (r) => r.status === "fulfilled",
      );
      this.failures = ok ? 0 : this.failures + 1;
      if ((this.failures >= 2 && !this.warned) || (ok && this.warned)) {
        const el = this.config.lang === "el";
        const title = ok
          ? el
            ? "Η παρακολούθηση επανήλθε"
            : "Monitoring recovered"
          : el
            ? "Απέτυχαν δύο έλεγχοι"
            : "Two monitoring checks failed";
        const message = ok
          ? el
            ? "Οι έλεγχοι πέρασαν.\nΜένει σε σένα: Επιβεβαίωσε τη λειτουργία."
            : "Checks passed.\nYour move: Confirm normal operation."
          : el
            ? "Άγνωστη αιτία.\nΜένει σε σένα: Έλεγξε τον συλλέκτη και τις ειδοποιήσεις."
            : "Cause unknown.\nYour move: Check the collector and alerts.";
        const sent = await Promise.allSettled(
          Object.values(this.routes).map(async (send) =>
            // Alektor adds a link of its own to a notice that has none.
            send({ title, message, click: this.config.endpoint + "/status" }),
          ),
        );
        if (sent.some((r) => r.status === "fulfilled")) this.warned = !ok;
        this.log(
          (ok ? "alert recovered " : "alert failed ") +
            Object.keys(this.routes)
              .map(
                (name, i) =>
                  name +
                  "=" +
                  (sent[i].status === "fulfilled" ? "sent" : "error"),
              )
              .join(" "),
        );
      }
      this.log(ok ? "check ok" : "check failed " + this.failures);
      return ok;
    } finally {
      this.running = false;
    }
  }
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const install = process.argv[2] === "install";
    const file = process.env.VIGLA_WATCH_FILE || ".watch.json";
    const raw = readFileSync(install ? 0 : file, "utf8");
    const routes = channels({ ...process.env, VIGLA_WEBHOOK: undefined });
    // Results only, never the settings. Start over at 256 KiB.
    const journal = file + ".log";
    const w = new Watchdog(JSON.parse(raw), routes, (line) => {
      try {
        let flag = "a";
        try {
          if (statSync(journal).size > 262144) flag = "w";
        } catch {}
        appendFileSync(journal, new Date().toISOString() + " " + line + "\n", {
          mode: 0o600,
          flag,
        });
      } catch {}
    });
    if (install) writeFileSync(file, raw, { mode: 0o600, flag: "wx" });
    else {
      if (!Object.keys(routes).length) throw Error();
      const check = () =>
        w
          .round()
          .catch(() => console.warn("Watchdog failed / Αποτυχία ελέγχου"));
      void check();
      setInterval(check, 300000);
    }
  } catch {
    console.error("Check watchdog setup / Έλεγξε τη ρύθμιση επιτήρησης");
    process.exitCode = 1;
  }
}
