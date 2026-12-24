import { mapFrames } from "./maps.js";
import { DatabaseSync } from "node:sqlite";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  randomUUID,
  randomBytes,
  timingSafeEqual,
  createHmac,
  createHash,
} from "node:crypto";
import {
  fit,
  fingerprint,
  clean,
  type EventV1,
} from "../../packages/core/index.js";

export const watcher = "watchdog";
export const key = () => randomBytes(32).toString("base64url");
export function same(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
// Newer Intl versions also accept numeric offsets, which do not track DST.
export function zone(value: string) {
  if (!value || /^[+-]/.test(value)) throw Error("Expected an IANA time zone");
  new Intl.DateTimeFormat("en", { timeZone: value });
  return value;
}
function defaultZone() {
  try {
    return zone(process.env.VIGLA_TZ || "UTC");
  } catch {
    console.warn(
      "Invalid VIGLA_TZ, using UTC / Άκυρη ζώνη VIGLA_TZ, χρήση UTC",
    );
    return "UTC";
  }
}
const day = 86400000;
const switchHash = (path: string) =>
  createHash("sha256").update(path).digest("hex");
function switchMaxAge(now: number) {
  const value = process.env.VIGLA_SWITCH_MAX_DAYS || "1095";
  const days = Number(value);
  if (/^[1-9]\d*$/.test(value) && days * day <= 8640000000000000 - now)
    return days * day;
  console.warn(
    "Invalid VIGLA_SWITCH_MAX_DAYS, using 1095 / Άκυρο όριο, χρήση 1095 ημερών",
  );
  return 1095 * day;
}
export type SwitchAccess = {
  hash: string;
  generation: number;
  created: number;
  days: number;
  until: number;
  cap: number;
};
export type App = {
  id: string;
  key: string;
  origins: string;
  lang: "el" | "en";
  tz: string;
  enabled: number;
  messages: number;
};
export class Store {
  db: DatabaseSync;
  secret: string;
  private started: number;
  private readonly switchMaxAge: number;
  private readonly legacySwitch: { upgraded: number; maxAge: number };
  readonly ownerZone = defaultZone();
  constructor(
    readonly dir = process.env.VIGLA_DATA || ".data",
    readonly now = Date.now,
  ) {
    this.started = now();
    this.switchMaxAge = switchMaxAge(this.started);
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
 CREATE TABLE IF NOT EXISTS switch_access(id INTEGER PRIMARY KEY CHECK(id=1),generation INTEGER NOT NULL);
 INSERT OR IGNORE INTO switch_access(id,generation) VALUES(1,1);
 CREATE TABLE IF NOT EXISTS switch_links(hash TEXT PRIMARY KEY, created INTEGER NOT NULL,
   last_used INTEGER, days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 365), max_until INTEGER NOT NULL) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS maps(app TEXT,release TEXT,file TEXT,data TEXT,PRIMARY KEY(app,release,file));
 CREATE TABLE IF NOT EXISTS events(app TEXT,id TEXT,at INTEGER,body TEXT,issue TEXT,mapped INTEGER,PRIMARY KEY(app,id));
 CREATE TABLE IF NOT EXISTS beats(app TEXT PRIMARY KEY,at INTEGER,interval INTEGER,quiet INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS issues(id TEXT PRIMARY KEY,app TEXT,fp TEXT,first INTEGER,last INTEGER,total INTEGER,state TEXT,release TEXT, UNIQUE(app,fp));
 CREATE INDEX IF NOT EXISTS event_issue ON events(issue,at);
 CREATE TABLE IF NOT EXISTS signals(id INTEGER PRIMARY KEY,issue TEXT REFERENCES issues(id) ON DELETE CASCADE,reason TEXT,at INTEGER,processed INTEGER DEFAULT 0);
 CREATE INDEX IF NOT EXISTS event_time ON events(at);`);
    if (
      !this.db
        .prepare("PRAGMA table_info(events)")
        .all()
        .some((col) => col.name === "mapped")
    )
      this.db.exec("ALTER TABLE events ADD COLUMN mapped INTEGER DEFAULT 0");
    // Whether the developer's own error sentence is kept. Off for every app
    // until its owner turns it on, and the recorder has to ask for it as well.
    // Serialize first open with concurrent CLI commands. Fill existing rows
    // only on upgrade, so future defaults never overwrite an app setting.
    this.legacySwitch = this.write(() => {
      const columns = this.db.prepare("PRAGMA table_info(apps)").all();
      if (!columns.some((col) => col.name === "messages"))
        this.db.exec("ALTER TABLE apps ADD COLUMN messages INTEGER DEFAULT 0");
      if (!columns.some((col) => col.name === "tz")) {
        this.db.exec(
          "ALTER TABLE apps ADD COLUMN tz TEXT NOT NULL DEFAULT 'UTC'",
        );
        this.db.prepare("UPDATE apps SET tz=?").run(this.ownerZone);
      }
      if (
        !this.db
          .prepare("PRAGMA table_info(switch_access)")
          .all()
          .some((col) => col.name === "upgraded")
      ) {
        this.db.exec(`ALTER TABLE switch_access ADD COLUMN upgraded INTEGER;
          ALTER TABLE switch_access ADD COLUMN legacy_max_age INTEGER`);
        this.db
          .prepare("UPDATE switch_access SET upgraded=?, legacy_max_age=?")
          .run(this.started, this.switchMaxAge);
      }
      // A stricter limit also applies to dormant links. Keep it even if the
      // operator later raises the limit for newly issued links.
      this.db
        .prepare(
          "UPDATE switch_access SET legacy_max_age=? WHERE legacy_max_age>?",
        )
        .run(this.switchMaxAge, this.switchMaxAge);
      this.db
        .prepare(
          "UPDATE switch_links SET max_until=created+? WHERE max_until>created+?",
        )
        .run(this.switchMaxAge, this.switchMaxAge);
      const legacy = this.db
        .prepare("SELECT upgraded,legacy_max_age FROM switch_access WHERE id=1")
        .get()!;
      return {
        upgraded: Number(legacy.upgraded),
        maxAge: Number(legacy.legacy_max_age),
      };
    });
  }
  private write<T>(work: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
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
      .prepare(
        "INSERT INTO apps(id,key,origins,lang,enabled,tz) VALUES(?,?,?,?,1,?)",
      )
      .run(id, token, origins.join(" "), lang, this.ownerZone);
    return token;
  }
  enrollment(endpoint: string, lang = "en") {
    const registered = this.db
      .prepare("SELECT key FROM apps WHERE id=?")
      .get(watcher);
    const token = this.sign("watchdog-token", 0);
    const key = registered?.key ?? this.create(watcher, [], lang);
    if (!registered) this.beat(watcher, 300000);
    return { token, key, endpoint, lang };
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
  private switchGeneration() {
    return Number(
      this.db.prepare("SELECT generation FROM switch_access WHERE id=1").get()!
        .generation,
    );
  }
  private switchSignature(generation: number, expires: number, fields: string) {
    // v1 signed only the initial deadline. v2 also binds the interval and a
    // random ID so even links issued in the same millisecond renew separately.
    return createHmac("sha256", this.secret)
      .update(
        `vigla:switch:${fields ? "v2" : "v1"}:${generation}:${expires}${fields}`,
      )
      .digest("base64url");
  }
  switchLink(days = 1) {
    if (!Number.isInteger(days) || days < 1 || days > 365)
      throw Error("Expected a switch lifetime of 1 to 365 days");
    return this.write(() => {
      const created = this.now();
      const expires = created + days * day;
      const fields = `&days=${days}&id=${randomBytes(16).toString("base64url")}`;
      const sig = this.switchSignature(
        this.switchGeneration(),
        expires,
        fields,
      );
      const path = `/s?expires=${expires}${fields}&sig=${sig}`;
      this.db
        .prepare(
          "INSERT INTO switch_links(hash,created,days,max_until) VALUES(?,?,?,?)",
        )
        .run(switchHash(path), created, days, created + this.switchMaxAge);
      return path;
    });
  }
  // Verification alone (including alert retries) must never count as a visit.
  authorizeSwitch(url: URL): SwitchAccess | undefined {
    if (url.pathname !== "/s") return;
    const match =
      /^\?expires=([1-9]\d{0,15})(&days=([1-9]\d{0,2})&id=[A-Za-z0-9_-]{22})?&sig=([A-Za-z0-9_-]{43})$/.exec(
        url.search,
      );
    if (!match) return;
    const [, first, fields = "", lifetime, sig] = match;
    const expires = Number(first);
    const generation = this.switchGeneration();
    if (
      !Number.isSafeInteger(expires) ||
      !same(this.switchSignature(generation, expires, fields), sig)
    )
      return;

    const hash = switchHash("/s" + url.search);
    const row = this.db
      .prepare(
        "SELECT created,last_used,days,max_until FROM switch_links WHERE hash=?",
      )
      .get(hash);
    const now = this.now();
    // Only v1 can be adopted without a row, and only before its signed deadline.
    // The upgrade timestamp is stable across restarts. Rounding up the time
    // remaining then cannot grant more days than the old whole-day interval.
    if (!row && (fields || expires <= now)) return;
    const days = fields
      ? Number(lifetime)
      : Math.ceil((expires - this.legacySwitch.upgraded) / day);
    if (days < 1 || days > 365) return;
    const created = expires - days * day;
    if (
      created > now ||
      (row && (row.days !== days || row.created !== created))
    )
      return;
    // v1 did not encode its issue date. Bound its age by the earliest possible
    // issue time so migration cannot reset the safety cap on an old capability.
    const policyCap = fields
      ? created + this.switchMaxAge
      : expires - 365 * day + this.legacySwitch.maxAge;
    // Raising the configured maximum must not resurrect an expired link.
    const cap = row ? Math.min(Number(row.max_until), policyCap) : policyCap;
    const until = Math.min(
      cap,
      row?.last_used == null ? expires : Number(row.last_used) + days * day,
    );
    if (now >= until) return;
    return { generation, hash, created, days, until, cap };
  }
  renewSwitch(access: SwitchAccess, change?: () => boolean) {
    return this.write(() => {
      // Recheck after the request body and the SQLite write lock. Revocation
      // cannot interleave with either an app change or its last-use update.
      const now = this.now();
      if (now >= access.until || access.generation !== this.switchGeneration())
        return;
      if (change && !change()) return;
      this.db
        .prepare(
          `INSERT INTO switch_links(hash,created,last_used,days,max_until) VALUES(?,?,?,?,?)
        ON CONFLICT(hash) DO UPDATE SET last_used=excluded.last_used,
          max_until=min(max_until,excluded.max_until)`,
        )
        .run(access.hash, access.created, now, access.days, access.cap);
      return {
        ...access,
        until: Math.min(access.cap, now + access.days * day),
      };
    });
  }
  revokeSwitch() {
    this.write(() => {
      this.db.exec(
        "UPDATE switch_access SET generation=generation+1 WHERE id=1; DELETE FROM switch_links",
      );
    });
  }
  setEnabled(id: string, enabled: boolean, access?: SwitchAccess) {
    const change = () =>
      !!this.db
        .prepare("UPDATE apps SET enabled=? WHERE id=?")
        .run(Number(enabled), id).changes;
    return access ? !!this.renewSwitch(access, change) : change();
  }
  ingest(app: App, events: EventV1[]) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const raw of events) {
        let e = clean(raw, !!app.messages);
        const mapped = mapFrames(this.db, app.id, e);
        if (mapped) e = fit(clean(e, !!app.messages));
        const at = this.now();
        if (
          !this.db
            .prepare("INSERT OR IGNORE INTO events VALUES(?,?,?,?,NULL,?)")
            .run(app.id, e.event_id, at, JSON.stringify(e), Number(mapped))
            .changes
        )
          continue;
        if (e.type === "heartbeat") {
          this.beat(app.id, e.interval!);
          continue;
        }
        if (app.id === watcher) continue;
        const fp = fingerprint(e, app.id);
        const old = this.db
          .prepare("SELECT * FROM issues WHERE app=? AND fp=?")
          .get(app.id, fp) as Issue | undefined;
        const id = old?.id ?? randomUUID();
        const total = (old?.total ?? 0) + 1;
        if (!old)
          this.db
            .prepare("INSERT INTO issues VALUES(?,?,?,?,?,1,'open',?)")
            .run(id, app.id, fp, at, at, e.release);
        else
          this.db
            .prepare("UPDATE issues SET last=?, total=?, state=? WHERE id=?")
            .run(
              at,
              total,
              old.state === "resolved" ? "reopened" : old.state,
              id,
            );
        this.db
          .prepare("UPDATE events SET issue=? WHERE app=? AND id=?")
          .run(id, app.id, e.event_id);
        const reason = !old
          ? "new"
          : old.state === "resolved"
            ? "again"
            : [10, 100, 1000].includes(total)
              ? "threshold"
              : "";
        if (reason && old?.state !== "muted")
          this.db
            .prepare("INSERT INTO signals(issue,reason,at) VALUES(?,?,?)")
            .run(id, reason, at);
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
  private transition(app: string, reason: string) {
    const now = this.now();
    this.db
      .prepare(
        "INSERT INTO issues VALUES(?,?, 'pulse',?,?,1,'open','-') ON CONFLICT(app,fp) DO UPDATE SET last=excluded.last,total=total+1,state=CASE WHEN state='muted' THEN state ELSE 'open' END",
      )
      .run(randomUUID(), app, now, now);
    this.db
      .prepare(
        "INSERT INTO signals(issue,reason,at) SELECT id,?,? FROM issues WHERE app=? AND fp='pulse' AND state!='muted'",
      )
      .run(reason, now, app);
  }
  beat(app: string, interval: number) {
    const wasQuiet = this.db
      .prepare("SELECT quiet FROM beats WHERE app=?")
      .get(app)?.quiet;
    this.db
      .prepare("INSERT OR REPLACE INTO beats VALUES(?,?,?,0)")
      .run(app, this.now(), interval);
    if (wasQuiet) this.transition(app, "back");
  }
  quiet(grace = 60000) {
    // Nobody could be heard while the collector itself was down. Count the
    // silence from its own start, or every restart would accuse every app.
    for (const row of this.db
      .prepare(
        "SELECT app FROM beats JOIN apps ON beats.app=apps.id WHERE enabled=1 AND quiet=0 AND max(at,?)+CASE WHEN app='watchdog' THEN 900000 ELSE 2*interval+? END<=?",
      )
      .all(this.started, grace, this.now())) {
      this.transition(String(row.app), "quiet");
      this.db.prepare("UPDATE beats SET quiet=1 WHERE app=?").run(row.app);
    }
  }
  change(id: string, state: "muted" | "resolved") {
    return this.db
      .prepare("UPDATE issues SET state=? WHERE id=?")
      .run(state, id).changes;
  }
  issue(id: string) {
    return this.db.prepare("SELECT * FROM issues WHERE id=?").get(id) as
      Issue | undefined;
  }
  latest(id: string): EventV1 | undefined {
    const row = this.db
      .prepare(
        "SELECT body FROM events WHERE issue=? ORDER BY at DESC,rowid DESC LIMIT 1",
      )
      .get(id);
    return row && JSON.parse(String(row.body));
  }
  retain(days = Number(process.env.VIGLA_EVENT_DAYS || 30)) {
    if (!(days > 0)) throw Error("Invalid retention");
    this.db
      .prepare("DELETE FROM events WHERE at<?")
      .run(this.now() - 86400000 * days);
    const lifetime = Number(process.env.VIGLA_ISSUE_DAYS || 180);
    if (lifetime > 0)
      this.db
        .prepare("DELETE FROM issues WHERE last<?")
        .run(this.now() - 86400000 * lifetime);
    const now = this.now();
    this.db
      .prepare(
        `DELETE FROM switch_links
      WHERE max_until <= ? OR coalesce(last_used,created) + days * ? <= ?`,
      )
      .run(now, day, now);
    this.db.exec("PRAGMA wal_checkpoint(PASSIVE)");
  }
  // Ingest keys are public. Without a ceiling one key can write about 38 GB in
  // a day, all of it inside the accepted rate. The oldest rows make room.
  trim(
    events = Number(process.env.VIGLA_MAX_EVENTS || 20000),
    issues = Number(process.env.VIGLA_MAX_ISSUES || 5000),
  ) {
    if (!(events > 0 && issues > 0)) throw Error("Invalid ceiling");
    // Heartbeats and canaries have done their work once they are counted.
    this.db
      .prepare("DELETE FROM events WHERE issue IS NULL AND at<?")
      .run(this.now() - 3600000);
    for (const { id } of this.db.prepare("SELECT id FROM apps").all()) {
      this.db
        .prepare(
          "DELETE FROM events WHERE rowid IN (SELECT rowid FROM events WHERE app=? ORDER BY at DESC,rowid DESC LIMIT -1 OFFSET ?)",
        )
        .run(id, events);
      this.db
        .prepare(
          "DELETE FROM issues WHERE rowid IN (SELECT rowid FROM issues WHERE app=? AND state!='muted' ORDER BY last DESC,rowid DESC LIMIT -1 OFFSET ?)",
        )
        .run(id, issues);
    }
  }
}

export type Issue = {
  id: string;
  app: string;
  first: number;
  last: number;
  total: number;
  state: string;
  release: string;
};
