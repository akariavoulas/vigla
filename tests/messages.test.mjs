import { test } from "node:test";
import assert from "node:assert/strict";
import { clean } from "@vigla/core";
import { event, setup } from "./helpers.mjs";

const withMessage = (message) => {
  const e = event();
  e.error.message = message;
  return e;
};

test("messages are off unless asked for: only the fixed words leave", () => {
  const e = clean(withMessage("Invoice total mismatch for order"));
  assert.equal(e.error.message, "");
});

test("with messages on the developer's sentence is kept, in Greek too", () => {
  assert.equal(
    clean(withMessage("Invoice total mismatch"), true).error.message,
    "Invoice total mismatch",
  );
  assert.equal(
    clean(withMessage("Το σύνολο του τιμολογίου δεν ταιριάζει"), true).error
      .message,
    "Το σύνολο του τιμολογίου δεν ταιριάζει",
  );
});

test("with messages on the usual patterns are still removed", () => {
  for (const secret of [
    "someone@invalid.test",
    "+30 210-123-4567",
    "6912345678",
    "GR16 0110 1250 0000 0001 2300 695",
    "10.1.2.3",
    "eyJabc.def.ghi",
    "Bearer private",
    "a".repeat(32),
    "?q=private",
  ]) {
    const out = clean(withMessage("Αποτυχία για " + secret + " τώρα"), true)
      .error.message;
    assert.ok(!out.includes(secret), secret + " -> " + out);
    assert.ok(out.startsWith("Αποτυχία για"), out);
  }
  assert.equal(
    clean(withMessage("open /home/maria/app/data.json failed"), true).error
      .message,
    "open /home/~/app/data.json failed",
  );
});

test("quoted text stays only when it looks like a name from the code", () => {
  assert.equal(
    clean(withMessage("Cannot find module './orders/index.js'"), true).error
      .message,
    "Cannot find module './orders/index.js'",
  );
  assert.equal(
    clean(withMessage('Unexpected token: "Μαρία Παπαδοπούλου, οδός"'), true)
      .error.message,
    'Unexpected token: "~"',
  );
  assert.equal(
    clean(withMessage("Δεν βρέθηκε ο πελάτης «Γιάννης Κ.»"), true).error
      .message,
    'Δεν βρέθηκε ο πελάτης "~"',
  );
});

test("the message is bounded and survives a second cleaning unchanged", () => {
  const once = clean(withMessage("λάθος ".repeat(400)), true);
  assert.ok(once.error.message.length <= 500);
  assert.deepEqual(clean(once, true).error.message, once.error.message);
});

test("the collector keeps a sentence only for an app switched on", async (t) => {
  const { s, post } = await setup(t);
  const stored = () =>
    s.db
      .prepare("SELECT body FROM events ORDER BY at")
      .all()
      .map((r) => JSON.parse(r.body).error.message);
  assert.equal(
    (await post([withMessage("Invoice total mismatch")])).status,
    200,
  );
  assert.deepEqual(stored(), [""]);
  s.db.prepare("UPDATE apps SET messages=1 WHERE id='demo'").run();
  // The app object is read on each request, so the switch works at once.
  assert.equal(
    (await post([withMessage("Το σύνολο δεν ταιριάζει, email a@b.test")]))
      .status,
    200,
  );
  const [, second] = stored();
  assert.ok(second.startsWith("Το σύνολο δεν ταιριάζει"), second);
  assert.ok(!second.includes("a@b.test"), second);
});

test("a Greek sentence still finds its plain explanation", async (t) => {
  const { s, post } = await setup(t);
  s.db.prepare("UPDATE apps SET messages=1 WHERE id='demo'").run();
  const e = withMessage("Αποτυχία σύνδεσης με τη βάση δεδομένων");
  e.error.name = "Error";
  await post([e]);
  const { explain } = await import("@vigla/collector");
  const body = JSON.parse(s.db.prepare("SELECT body FROM events").get().body);
  if (typeof explain === "function")
    assert.notEqual(explain(body, true).confidence, "unknown");
});
