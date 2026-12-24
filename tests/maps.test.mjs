import { test } from "node:test";
import assert from "node:assert/strict";
import { setup, event } from "./helpers.mjs";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { Alerts } from "@vigla/collector";
test("source maps are scoped to app and release without source content", async (t) => {
  const { s, dir, app } = await setup(t);
  const other = s.app(s.create("other", ["https://other.invalid"]));
  mkdirSync(dir + "/maps");
  writeFileSync(
    dir + "/maps/app.js.map",
    JSON.stringify({
      version: 3,
      file: "app.js",
      sources: ["/home/person/component.ts"],
      sourcesContent: ["sensitive"],
      names: ["original"],
      mappings: "AAAAA",
    }),
  );
  execFileSync(
    process.execPath,
    [
      "apps/collector/dist/index.js",
      "sourcemaps",
      "upload",
      "--app",
      "demo",
      "--release",
      "r1",
      dir + "/maps",
    ],
    { env: { ...process.env, VIGLA_DATA: dir } },
  );
  const map = s.db.prepare("select data from maps").get().data;
  assert.doesNotMatch(map, /person|sensitive/);
  s.ingest(app, [event(), { ...event(), release: "r2" }]);
  s.ingest(other, [event()]);
  const rows = s.db.prepare("select * from events order by rowid").all();
  assert.deepEqual(
    rows.map((r) => r.mapped),
    [1, 0, 0],
  );
  const frame = JSON.parse(rows[0].body).error.frames[0];
  assert.equal(frame.fn, "original");
  assert.equal(frame.file, "component.ts");
  const a = new Alerts(s, {});
  assert.match(
    a.notice(s.issue(rows[1].issue), "new").message,
    /Location unreadable/,
  );
});
