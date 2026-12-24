import { setTimeout as wait } from "node:timers/promises";
import { summary } from "./page.js";
import type { Store, Issue } from "./store.js";
import type { Channels, Notice } from "../notify.js";
type Signal = { id: number; issue: string; reason: string; at: number };
type Job = {
  id: number;
  issue: string;
  reason: string;
  channel: string;
  attempt: number;
};
export class Alerts {
  busy = false;
  constructor(
    readonly s: Store,
    readonly routes: Channels,
    readonly base = process.env.VIGLA_URL || "http://localhost:3000",
  ) {
    s.db
      .exec(`CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,issue TEXT REFERENCES issues(id) ON DELETE CASCADE,reason TEXT,channel TEXT,attempt INTEGER DEFAULT 0,due INTEGER);
 CREATE TABLE IF NOT EXISTS attempts(id INTEGER PRIMARY KEY,job INTEGER,at INTEGER,channel TEXT,ok INTEGER);
 CREATE TABLE IF NOT EXISTS notices(app TEXT,at INTEGER);
 CREATE INDEX IF NOT EXISTS due_jobs ON jobs(due);
 CREATE INDEX IF NOT EXISTS pending ON signals(processed);`);
  }
  notice(i: Issue, reason: string): Notice {
    const { title, message } = summary(this.s, i, reason);
    return { title, message, click: this.base + this.s.link(i.id) };
  }
  // An explicit admin request has no issue or durable job. Keep the link
  // out of SQLite and logs. Retry failed channels only while the CLI runs.
  async sendSwitch(notice: Notice) {
    const routes = Object.entries(this.routes);
    if (!routes.length) throw Error("No channels configured");
    const results = await Promise.all(
      routes.map(async ([name, send]) => {
        for (const delay of [0, 1000, 2000]) {
          if (delay) await wait(delay);
          if (!notice.click || !this.s.authorizeSwitch(new URL(notice.click)))
            return false;
          let ok = false;
          try {
            await send(notice);
            ok = true;
          } catch {}
          this.s.db
            .prepare(
              "INSERT INTO attempts(job,at,channel,ok) VALUES(NULL,?,?,?)",
            )
            .run(this.s.now(), name, Number(ok));
          if (ok) return true;
        }
        return false;
      }),
    );
    if (results.includes(false)) throw Error("Switch delivery failed");
  }
  private dispatch() {
    const db = this.s.db,
      now = this.s.now();
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("DELETE FROM notices WHERE at<=?").run(now - 3600000);
      // Keep the last outcome of each channel however old it is. The watchdog
      // reads it, and a month without incidents is not a broken channel.
      db.prepare(
        "DELETE FROM attempts WHERE at<? AND id NOT IN (SELECT max(id) FROM attempts GROUP BY channel)",
      ).run(now - 30 * 86400000);
      const signals = db
        .prepare(
          "SELECT * FROM signals WHERE processed=0 ORDER BY id LIMIT 200",
        )
        .all() as Signal[];
      for (const signal of signals) {
        const i = this.s.issue(signal.issue)!;
        const { n } = db
          .prepare("SELECT count(*) n FROM notices WHERE app=?")
          .get(i.app)!;
        const overflow = Number(n) >= 6;
        if (!overflow && i.state !== "muted") this.enqueue(i, signal.reason);
        db.prepare("UPDATE signals SET processed=? WHERE id=?").run(
          overflow && i.state !== "muted" ? 2 : 1,
          signal.id,
        );
      }
      const waiting = db
        .prepare(
          `SELECT app,count(*) n,min(issue) issue FROM signals JOIN issues ON issue=issues.id
 WHERE processed=2 AND state!='muted' GROUP BY app`,
        )
        .all();
      for (const row of waiting) {
        if (
          Number(
            db
              .prepare("SELECT count(*) n FROM notices WHERE app=?")
              .get(row.app)?.n,
          ) >= 6
        )
          continue;
        this.enqueue(this.s.issue(String(row.issue))!, "summary" + row.n);
        db.prepare(
          "UPDATE signals SET processed=1 WHERE processed=2 AND issue IN (SELECT id FROM issues WHERE app=?)",
        ).run(row.app);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  private enqueue(i: Issue, reason: string) {
    this.s.db
      .prepare("INSERT INTO notices VALUES(?,?)")
      .run(i.app, this.s.now());
    for (const name of Object.keys(this.routes))
      this.s.db
        .prepare("INSERT INTO jobs(issue,reason,channel,due) VALUES(?,?,?,?)")
        .run(i.id, reason, name, this.s.now());
  }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      this.s.quiet();
      this.dispatch();
      const db = this.s.db;
      const jobs = db
        .prepare("SELECT * FROM jobs WHERE due<=? ORDER BY due LIMIT 12")
        .all(this.s.now()) as Job[];
      await Promise.all(
        jobs.map(async (j) => {
          const i = this.s.issue(j.issue);
          let ok = false;
          if (i && i.state !== "muted") {
            try {
              await this.routes[j.channel](this.notice(i, j.reason));
              ok = true;
            } catch {}
            db.prepare(
              "INSERT INTO attempts(job,at,channel,ok) VALUES(?,?,?,?)",
            ).run(j.id, this.s.now(), j.channel, Number(ok));
          }
          // About four and a half hours in all: 10 s, 20 s, 40 s ... 1 h.
          if (ok || j.attempt >= 12 || !i || i.state === "muted")
            db.prepare("DELETE FROM jobs WHERE id=?").run(j.id);
          else
            db.prepare(
              "UPDATE jobs SET attempt=attempt+1,due=? WHERE id=?",
            ).run(
              this.s.now() + Math.min(3600000, 10000 * 2 ** j.attempt),
              j.id,
            );
        }),
      );
    } finally {
      this.busy = false;
    }
  }
}
