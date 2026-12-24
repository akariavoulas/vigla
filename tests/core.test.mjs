import { test } from "node:test";
import assert from "node:assert/strict";
import { scrub, clean, valid, fingerprint, fit } from "@vigla/core";
import { event } from "./helpers.mjs";
for (const secret of [
  "someone@invalid.test",
  "+30 210-123-4567",
  "123456789",
  "GR16 0110 1250 0000 0001 2300 695",
  "10.1.2.3",
  "fe80::abcd",
  "::1",
  "2001:db8:0:1:0:0:0:1",
  "eyJabc.def.ghi",
  "Bearer private",
  "a".repeat(32),
  "?q=private#more",
  "#fragment",
  "Ελένη Παράδειγμα",
  "/home/jane/x",
  "/Users/jane/x",
  "C:\\Users\\jane\\a.js",
]) {
  test("redacts " + secret.slice(0, 12), () =>
    assert.ok(!scrub("failure " + secret + " now").includes(secret)),
  );
}
test("paths and URLs", () => {
  assert.equal(scrub("C:\\Users\\name\\app.js"), "C:\\Users\\~\\app.js");
  assert.equal(scrub("/Users/name/x /home/name/y"), "/Users/~/x /home/~/y");
  assert.equal(
    scrub("https://host/foo?email=a@b.org#frag"),
    "https://host/foo",
  );
});
test("fields cannot reassemble personal information", () => {
  const e = event();
  e.error.frames[0].file = "/home/person/app.js?token=hidden";
  e.error.message = "Ελένη Παράδειγμα person@domain.test";
  e.breadcrumbs = [
    {
      ts: 1,
      cat: "click",
      msg: "person@",
      data: { id: "domain.test", name: "Αντώνης", tag: "INPUT" },
    },
    { ts: 2, cat: "console", msg: "1234", data: { name: "56789" } },
  ];
  const out = JSON.stringify(clean(e));
  assert.doesNotMatch(out, /person|domain|hidden|Ελένη|Αντώνης|1234.*56789/);
});
test("fingerprints ignore volatile values and line numbers but separate apps", () => {
  const a = event(),
    b = event();
  a.error.message =
    'failed "red" 161 https://host/a abcdef0123 ' + crypto.randomUUID();
  b.error.message =
    'failed "blue" 2910 https://other/b 3acbedf1 ' + crypto.randomUUID();
  b.release = "new";
  b.error.frames[0].line++;
  assert.equal(fingerprint(a, "one"), fingerprint(b, "one"));
  assert.notEqual(fingerprint(a, "one"), fingerprint(a, "two"));
});
test("strict nested shape and UTF-8 size budget", () => {
  const e = event();
  assert.ok(valid(e));
  for (const wrong of [
    { app: "mine" },
    { type: "other" },
    { ts: -1 },
    { event_id: "x" },
    { sdk: {} },
    { context: { ...e.context, age: "1" } },
    { breadcrumbs: [{ cat: "click", ts: 1, msg: "a", data: { value: "x" } }] },
    { error: { ...e.error, message: "x".repeat(501) } },
  ])
    assert.ok(!valid({ ...e, ...wrong }));
  e.error.frames = Array(50).fill({
    ...e.error.frames[0],
    file: "π".repeat(400),
  });
  assert.ok(!valid(e));
  assert.ok(valid(fit(e)));
});
test("encoded email, spaced home folders and split bearer fields are removed", () => {
  const e = event();
  e.context.path = "/user/personal%40example.invalid";
  e.breadcrumbs = [
    { ts: 1, cat: "click", msg: "Bearer", data: { name: "private" } },
  ];
  e.error.frames[0].file = "C:\\Users\\Synthetic Person\\file.js";
  assert.doesNotMatch(
    JSON.stringify(clean(e)),
    /personal|example.invalid|private|Synthetic|Person/,
  );
});
test("a second of maximum-length unbroken fields stays inside 250 ms", () => {
  const field = "A".repeat(2048);
  const started = performance.now();
  for (let n = 0; n < 60; n++) assert.equal(scrub(field), "~");
  assert.ok(performance.now() - started < 250);
});

test("check punctuation survives both passes, sensitive names do not", () => {
  const name = (value) => {
    const e = event("check");
    e.error.name = value;
    const once = clean(e);
    assert.equal(clean(once).error.name, once.error.name);
    return once.error.name;
  };
  for (const label of [
    "Σύνολο (ΦΠΑ): [α, β] / ημέρα",
    "invoice(a,b): /cart/items",
  ])
    assert.equal(name(label), label);
  for (const value of [
    "person@example.test",
    "+30 (210) 123-4567",
    "123456789",
    "Bearer " + crypto.randomUUID(),
    crypto.randomUUID(),
    "/pay?private=yes",
    "10.1.2.3",
    "a".repeat(55) + " user@example.test",
  ])
    assert.equal(name("ID (" + value + ")"), "~");
  assert.doesNotMatch(name("<script>alert(1)</script>"), /[<>]/);
});
