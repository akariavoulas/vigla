import { test } from "node:test";
import assert from "node:assert/strict";
import { Alerts, explain } from "@vigla/collector";
import { clean } from "@vigla/core";
import { event, setup } from "./helpers.mjs";
const cases = [
  ["check", "Check failed"],
  ["sdk_error", "Recording failed"],
  ["resource SCRIPT", "File missing"],
  ["resource IMG", "Image did not load"],
  ["server 503", "Server failed"],
  ["timeout", "Timed out"],
  ["offline", "No connection"],
  ["network failed", "Request failed"],
  ["null", "Missing value"],
  ["not a function", "Action unavailable"],
  ["quota", "Save failed"],
  ["out of memory", "App ran out of room"],
  ["permission denied", "Access denied"],
  ["JSON", "Unreadable data"],
  ["MODULE_NOT_FOUND", "Part missing"],
  ["ENOENT", "File unavailable"],
  ["database ECONNREFUSED", "Data unavailable"],
  ["ECONNREFUSED", "Connection refused"],
  ["EADDRINUSE", "Start failed"],
  ["certificate", "Secure connection failed"],
  ["ENOSPC", "Write failed"],
  ["ENOTFOUND", "Address not found"],
  ["ECONNRESET", "Connection lost"],
  ["aborted", "Action stopped"],
  ["call stack", "Too many steps"],
  ["CORS", "Browser blocked access"],
  ["SyntaxError", "Instructions unreadable"],
  ["failed connection", "Connection failed"],
  ["ReferenceError", "Part of the app is missing"],
];
for (const [input, what] of cases)
  test("EN and EL · " + what, () => {
    const e = event();
    e.error.message = input;
    if (input.startsWith("resource")) {
      e.type = "resource";
      e.error.name = input.split(" ")[1];
    }
    if (["check", "sdk_error"].includes(input)) e.type = input;
    if (/^(?:Syntax|Reference)Error$/.test(input)) e.error.name = input;
    const en = explain(clean(e), false),
      el = explain(clean(e), true);
    assert.equal(en.what, what);
    assert.notEqual(en.confidence, "unknown");
    assert.equal(el.confidence, en.confidence);
    for (const k of ["what", "cause", "action"]) {
      assert.match(el[k], /[α-ωΑ-Ω]/);
      assert.ok(en[k]);
    }
  });
test("unknown cause and localized phone facts", async (t) => {
  const { s, app } = await setup(t);
  const e = event();
  e.error.message = "unclassified";
  const b = event();
  b.error.message = e.error.message;
  b.release = "r2";
  s.ingest(app, [e, b]);
  const i = s.db.prepare("select * from issues").get(),
    a = new Alerts(s, {});
  const n = a.notice(i, "new");
  assert.match(n.message, /2 sessions since/);
  assert.match(n.message, /Unknown cause\nYour move:/);
  s.db.exec("UPDATE apps SET lang='el'");
  assert.match(a.notice(i, "again").message, /Άγνωστη αιτία\nΜένει σε σένα:/);
});
test("signed incident expiry, tamper, issue binding, escaping and actions", async (t) => {
  const { s, app, url } = await setup(t);
  const e = event();
  e.context.path = "/<script>alert(1)</script>";
  s.ingest(app, [e, event("check")]);
  const [a, b] = s.db.prepare("select id from issues order by rowid").all();
  const link = s.link(a.id);
  for (const path of [
    s.link(a.id, s.now() - 1),
    link + "x",
    link.replace(a.id, b.id),
    "/i/" + a.id,
  ]) {
    assert.equal((await fetch(url + path)).status, 403);
  }
  const r = await fetch(url + link);
  assert.match(r.headers.get("content-security-policy"), /default-src 'none'/);
  const html = await r.text();
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  for (const [action, state] of [
    ["resolve", "resolved"],
    ["mute", "muted"],
  ]) {
    const route = url + link.replace("?", "/" + action + "?");
    assert.equal((await fetch(route + "x", { method: "POST" })).status, 403);
    assert.equal(
      (await fetch(route, { method: "POST", redirect: "manual" })).status,
      303,
    );
    assert.equal(s.issue(a.id).state, state);
  }
});
