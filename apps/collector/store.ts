import { DatabaseSync } from "node:sqlite";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, timingSafeEqual, createHmac } from "node:crypto";
import { clean, type EventV1 } from "../../packages/core/index.js";

export const key = () => randomBytes(32).toString("base64url");
export function same(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export type App = {
  id: string;
  key: string;
  origins: string;
  lang: "el" | "en";
  enabled: number;
};
export class Store {
  db: DatabaseSync;
  secret: string;
  constructor(
    readonly dir = process.env.VIGLA_DATA || ".data",
    readonly now = Date.now,
  ) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    const path = join(dir, "signing");
    try {
      writeFileSync(path, key(), { flag: "wx", mode: 0o600 });
    } catch (e: any) {
      if (e.code !== "EEXIST") throw e;
    }
    this.secret = readFileSync(path, "utf8");
    if (this.secret.length !== 43) throw Error("Invalid signing file");
    const file = join(dir, "events.sqlite");
    this.db = new DatabaseSync(file);
    chmodSync(file, 0o600);
    this.db.exec(`PRAGMA busy_timeout=2000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS apps(id TEXT PRIMARY KEY,key TEXT UNIQUE,origins TEXT,lang TEXT,enabled INTEGER);
 CREATE TABLE IF NOT EXISTS events(app TEXT,id TEXT,at INTEGER,body TEXT,issue TEXT,PRIMARY KEY(app,id));
 CREATE INDEX IF NOT EXISTS event_time ON events(at);`);
  }
  create(id: string, origins: string[] = [], lang = "en") {
    if (
      !/^[a-zA-Z0-9_-]{1,48}$/.test(id) ||
      !["el", "en"].includes(lang) ||
      origins.some((x) => !/^https?:/.test(x) || new URL(x).origin !== x)
    )
      throw Error("Invalid app, language or origin");
    const token = key();
    this.db
      .prepare("INSERT INTO apps VALUES(?,?,?,?,1)")
      .run(id, token, origins.join(" "), lang);
    return token;
  }
  app(token: string) {
    const row = this.db.prepare("SELECT * FROM apps WHERE key=?").get(token) as
      App | undefined;
    return row && same(row.key, token) ? row : undefined;
  }
  sign(id: string, until: number) {
    return createHmac("sha256", this.secret)
      .update(id + "." + until)
      .digest("base64url");
  }
  link(id: string, until = this.now() + 86400000) {
    return "/i/" + id + "?expires=" + until + "&sig=" + this.sign(id, until);
  }
  authorized(id: string, url: URL) {
    const until = Number(url.searchParams.get("expires"));
    return (
      Number.isSafeInteger(until) &&
      until > this.now() &&
      same(this.sign(id, until), url.searchParams.get("sig") || "")
    );
  }
  ingest(app: App, events: EventV1[]) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const raw of events) {
        const e = clean(raw);
        this.db
          .prepare("INSERT OR IGNORE INTO events VALUES(?,?,?,?,NULL)")
          .run(app.id, e.event_id, this.now(), JSON.stringify(e));
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
  retain(days = Number(process.env.VIGLA_EVENT_DAYS || 30)) {
    if (!(days > 0)) throw Error("Invalid retention");
    this.db
      .prepare("DELETE FROM events WHERE at<?")
      .run(this.now() - 86400000 * days);
    this.db.exec("PRAGMA wal_checkpoint(PASSIVE)");
  }
}
