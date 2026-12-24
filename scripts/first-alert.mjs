// A complete, local install check. Use a disposable store and a fake phone.
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const entry = new URL(
  process.argv[2] || "../apps/collector/dist/index.js",
  import.meta.url,
);
const { Store, collector, channels } = await import(entry);
const dir = mkdtempSync(join(process.env.VIGLA_DATA || ".", "smoke-"));
const s = new Store(dir);
const topic = randomUUID();
let notice;
const phone = createServer(async (req, res) => {
  let raw = "";
  for await (const part of req) raw += part;
  notice = JSON.parse(raw);
  res.end("{}");
});
async function start(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + server.address().port;
}
const dest = await start(phone);
const server = collector(
  s,
  240,
  1200,
  channels({ VIGLA_TOPIC: topic, VIGLA_SERVER: dest }),
);
try {
  const endpoint = await start(server);
  const snippet = execFileSync(
    process.execPath,
    [fileURLToPath(entry), "app", "create", "sample"],
    { encoding: "utf8", env: { VIGLA_URL: endpoint, VIGLA_DATA: dir } },
  );
  const options = JSON.parse(
    snippet.slice(snippet.indexOf("(") + 1, snippet.lastIndexOf(")")),
  );
  const sdk = await import(process.argv[3] || "../packages/node/dist/index.js");
  sdk.init(options);
  sdk.check("Example", () => false);
  for (let i = 0; i < 100 && !notice; i++) await wait(100);
  assert.ok(
    notice && notice.topic === topic && notice.message.includes("Check failed"),
  );
  const page = await fetch(
    endpoint + new URL(notice.click).pathname + new URL(notice.click).search,
  );
  assert.ok(page.ok && (await page.text()).includes("I fixed it"));
  console.log(
    "Local test alert received / Ελήφθη τοπική δοκιμαστική ειδοποίηση",
  );
  console.log(notice.message);
} finally {
  for (const srv of [server, phone]) {
    srv.closeAllConnections();
    srv.close();
    await srv.drain?.();
  }
  s.db.close();
  rmSync(dir, { recursive: true, force: true });
}
