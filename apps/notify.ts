import { randomUUID } from "node:crypto";
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";
import { execFile } from "node:child_process";
// A notice without a link only informs. The watchdog sends those, because
// its one address is the collector that has just stopped answering.
export type Notice = { title: string; message: string; click?: string };
export type Channels = Record<string, (n: Notice) => Promise<void>>;
async function post(url: string, body: unknown, bark = false) {
  const u = new URL(url);
  if (
    u.protocol !== "https:" &&
    !["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)
  )
    throw Error();
  const r = await fetch(u, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    await r.body?.cancel();
    throw Error();
  }
  if (bark) {
    const stream = r.body?.getReader();
    let text = "";
    if (!stream) throw Error();
    for (;;) {
      const { done, value } = await stream.read();
      if (done) break;
      if (text.length + value.length > 4096) {
        await stream.cancel();
        throw Error();
      }
      text += Buffer.from(value).toString();
    }
    if (JSON.parse(text).code !== 200) throw Error();
  } else await r.body?.cancel();
}
// npm puts "alektor.cmd" on the PATH of Windows, and Node does not start .cmd
// files without a shell. Run the script that the .cmd file points to.
function alektor(env: NodeJS.ProcessEnv, platform: string) {
  const windows = platform === "win32";
  for (const dir of (env.PATH || env.Path || "")
    .split(delimiter)
    .filter(Boolean))
    for (const [file, ...rest] of windows
      ? [
          [join(dir, "alektor.exe")],
          [
            join(dir, "alektor.cmd"),
            join(dir, "node_modules", "alektor", "bin", "alektor.js"),
          ],
        ]
      : [[join(dir, "alektor")]])
      try {
        for (const f of [file, ...rest]) accessSync(f, constants.X_OK);
        return rest.length ? [process.execPath, ...rest] : [file];
      } catch {}
}
export function channels(
  env: NodeJS.ProcessEnv,
  platform: string = process.platform,
): Channels {
  const get = (k: string) => env["VIGLA_" + k] || env["ALEKTOR_" + k];
  const result: Channels = {};
  const device_key = get("BARK_KEY"),
    topic = get("TOPIC"),
    phone = get("PHONE");
  if (device_key && phone !== "android")
    result.bark = ({ title, message, click }) =>
      post(
        (get("BARK_SERVER") || "https://api.day.app").replace(/\/+$/, "") +
          "/push",
        {
          device_key,
          title,
          body: message,
          ...(click ? { url: click } : {}),
          group: "Alektor",
          level: "active",
          id: randomUUID(),
        },
        true,
      );
  if (topic && (!result.bark || phone === "both"))
    result.ntfy = ({ title, message, click }) =>
      post(get("SERVER") || "https://ntfy.sh", {
        topic,
        title,
        message,
        priority: 4,
        tags: ["bell"],
        ...(click
          ? { click, actions: [{ action: "view", label: "Open", url: click }] }
          : {}),
      });
  const hook = env.VIGLA_WEBHOOK;
  if (hook) result.webhook = (n) => post(hook, n);
  const command = alektor(env, platform);
  if (command)
    result.local = ({ title, message, click }) =>
      new Promise((resolve, reject) =>
        execFile(
          command[0],
          [
            ...command.slice(1),
            "notify",
            message,
            "--event",
            "info",
            "--title",
            title,
            ...(click ? ["--url", click] : []),
          ],
          // Alektor returns only after its sound has played, which takes
          // longer than five seconds on Windows. A shorter limit killed it
          // after the alert had gone out and reported a failed delivery.
          { timeout: 30000, windowsHide: true, maxBuffer: 16384 },
          (err) => (err ? reject(err) : resolve()),
        ),
      );
  return result;
}
