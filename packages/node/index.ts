import { request as http } from "node:http";
import { request as https } from "node:https";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  session,
  options,
  type Delivery,
  type Options,
} from "../core/session.js";
import { valid } from "../core/index.js";
export interface NodeOptions extends Options {
  heartbeat?: boolean;
  interval?: number;
  directory?: string;
}
let current: ReturnType<typeof session> | undefined;
let warned = false;
const send: Delivery = (url, body) =>
  new Promise((resolve, reject) => {
    const req = (url.startsWith("https:") ? https : http)(
      url,
      { method: "POST", agent: false, signal: AbortSignal.timeout(3000) },
      (res) => {
        res.on("error", reject);
        if (res.statusCode !== 200) {
          reject();
          res.destroy();
          return;
        }
        let text = "";
        res.on("data", (chunk: Buffer) => {
          try {
            if (text.length + chunk.length > 1024) {
              reject();
              res.destroy();
            } else text += chunk.toString();
          } catch {
            reject();
          }
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(text));
          } catch {
            reject();
          }
        });
      },
    );
    req.on("error", reject);
    req.on("socket", (socket) => {
      try {
        socket.unref();
      } catch {}
    });
    req.end(body);
  });
// The dying process cannot wait for promises or install an exception handler.
// Hand the bounded packet to an independent, short-lived, silent sender.
const fatal: Delivery = async (url, body) => {
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./crash.js", import.meta.url))],
    {
      stdio: "ignore",
      detached: true,
      windowsHide: true,
      env: { URL_TARGET: url, PACKET: body },
    },
  );
  child.on("error", () => {});
  child.unref();
  return { enabled: true, sample_rate: 1, max_per_minute: 30 };
};
export function init(input: NodeOptions) {
  try {
    if (current) return;
    const o = options(input);
    const {
      heartbeat = false,
      interval = 300000,
      directory = ".vigla-queue",
    } = input;
    if (
      typeof heartbeat !== "boolean" ||
      !Number.isInteger(interval) ||
      interval < 2000 ||
      interval > 86400000 ||
      typeof directory !== "string"
    )
      throw Error();
    const s = (current = session(
      o,
      "node",
      () => ({ os: process.platform, device: "server" }),
      send,
      (fn, n) => setTimeout(fn, n).unref(),
    ));
    process.on("uncaughtExceptionMonitor", (err, origin) =>
      s.guard(() => {
        s.capture(
          err,
          origin === "unhandledRejection" ? "unhandledrejection" : "error",
        );
        if (
          !process.listenerCount("uncaughtException") &&
          !process.hasUncaughtExceptionCaptureCallback()
        )
          s.flush(undefined, fatal);
      }),
    );
    if (heartbeat) {
      const beat = () =>
        s.guard(() => s.record("heartbeat", "Heartbeat", "", [], interval));
      setInterval(beat, interval).unref();
      setImmediate(beat).unref();
    }
    if (o.persist) {
      const file = join(directory, o.key + ".json");
      void mkdir(directory, { recursive: true, mode: 0o700 })
        .then(async () => {
          const text = await readFile(file, "utf8").catch(() => "[]");
          const saved = JSON.parse(text);
          let pending: string | undefined,
            writing = false;
          async function write() {
            if (writing) return;
            writing = true;
            try {
              while (pending !== undefined) {
                const data = pending;
                pending = undefined;
                await writeFile(file, data, { mode: 0o600 });
              }
            } finally {
              writing = false;
            }
          }
          s.guard(() =>
            s.persist(
              Array.isArray(saved) ? saved.slice(-30).filter(valid) : [],
              (q) => {
                pending = JSON.stringify(q);
                void write().catch(() => {});
              },
            ),
          );
        })
        .catch(() => {});
    }
  } catch {
    try {
      if (input?.env === "development" && !warned) {
        warned = true;
        console.warn("Invalid recorder configuration");
      }
    } catch {}
  }
}
export function capture(err: unknown) {
  try {
    current?.capture(err);
  } catch {}
}
export function check(name: string, fn: () => unknown) {
  try {
    current?.check(name, fn);
  } catch {}
}
export function disable() {
  try {
    current?.disable();
  } catch {}
}
