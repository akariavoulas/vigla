import { test } from "node:test";
import assert from "node:assert/strict";
import { event, setup } from "./helpers.mjs";
import { readFileSync, readdirSync, statSync } from "node:fs";
test("hostile envelope, key, origin and atomic validation", async (t) => {
  const { s, url, post, key } = await setup(t);
  assert.deepEqual(await (await fetch(url + "/health")).json(), { ok: true });
  for (const body of [
    "{",
    "[".repeat(50000) + "]".repeat(50000),
    "x".repeat(700000),
  ]) {
    assert.ok(
      (await fetch(url + "/api/v1/ingest", { method: "POST", body })).status >=
        400,
    );
  }
  assert.equal(
    (await post([event()], key, "https://evil.invalid")).status,
    403,
  );
  assert.equal(
    (await post([event()], key.split("").reverse().join(""))).status,
    403,
  );
  for (const batch of [
    [],
    [event(), null],
    [event(), { ...event(), app: "foreign" }],
    Array(21).fill(event()),
    [false],
  ]) {
    assert.equal((await post(batch)).status, 400);
  }
  assert.equal(s.db.prepare("SELECT COUNT(*) n FROM events").get().n, 0);
});
test("WAL and disk contain neither socket address nor raw message, retention and permissions", async (t) => {
  let time = Date.now();
  const { dir, s, post } = await setup(t, { now: () => time });
  const e = event();
  e.error.message = "o@personal.invalid +30 211 2222222";
  const r = await post([e]);
  assert.deepEqual(await r.json(), {
    enabled: true,
    sample_rate: 1,
    max_per_minute: 30,
  });
  assert.equal(s.db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  assert.equal(statSync(dir + "/signing").mode & 0o777, 0o600);
  for (const f of readdirSync(dir))
    assert.doesNotMatch(
      readFileSync(dir + "/" + f, "latin1"),
      /127\.0\.0\.1|personal\.invalid|2222222/,
    );
  assert.equal(s.db.prepare("SELECT count(*) n FROM events").get().n, 1);
  time += 31 * 86400000;
  s.retain();
  assert.equal(s.db.prepare("SELECT count(*) n FROM events").get().n, 0);
});
for (const gate of ["limit", "client"])
  test("enforce " + gate, async (t) => {
    const { post } = await setup(t, { [gate]: 1 });
    assert.equal((await post()).status, 200);
    assert.equal((await post()).status, 429);
  });
test("group releases, deduplicate retries, reopen, mute and expire", async (t) => {
  let clock = Date.now();
  const { s, post } = await setup(t, { now: () => clock });
  const a = event(),
    b = event();
  b.release = "r2";
  b.error.frames[0].line++;
  await post([a, a, b]);
  const rows = s.db.prepare("SELECT * FROM issues").all();
  assert.equal(rows.length, 1);
  const [{ id, total, release }] = rows;
  assert.equal(total, 2);
  assert.equal(release, "r1");
  s.change(id, "resolved");
  await post();
  assert.equal(s.issue(id).state, "reopened");
  s.change(id, "muted");
  await post(Array.from({ length: 10 }, () => event()));
  assert.equal(s.issue(id).total, 13);
  assert.deepEqual(
    s.db
      .prepare("SELECT reason FROM signals")
      .all()
      .map((r) => r.reason),
    ["new", "again"],
  );
  clock += 181 * 86400000;
  s.retain();
  assert.equal(s.issue(id), undefined);
});
