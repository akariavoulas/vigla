import { request as http } from "node:http";
import { request as https } from "node:https";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  session,
  options,
  type Delivery,
  type Options,
} from "../core/session.js";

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
const marker = "VIGLA_SENDER";
// In Electron and in a single-file executable, process.execPath is the host
// application itself. Starting it would open a second copy, which would crash
// the same way and start a third, without end. Only a plain node binary will do.
function plainNode() {
  return (
    /^node(?:js|\d+)?(?:\.exe)?$/i.test(basename(process.execPath)) &&
    !process.versions.electron &&
    !process.getBuiltinModule?.("node:sea")?.isSea()
  );
}
// The promise stays open on purpose: nobody is left to learn the outcome, so a
// persisted queue keeps its copy and the collector drops the duplicate by id.
const last: Delivery = (url, body) =>
  new Promise(() => {
    if (!plainNode()) return;
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL("./crash.js", import.meta.url))],
      {
        stdio: "ignore",
        detached: true,
        windowsHide: true,
        env: { [marker]: "1", VIGLA_TARGET: url, VIGLA_PACKET: body },
      },
    );
    child.on("error", () => {});
    child.unref();
  });
export function init(input: NodeOptions) {
  try {
    // Second lock on the same door: a process we started never records.
    if (current || process.env[marker]) return;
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
      randomUUID, // Node 18 has no global crypto object.
    ));
    let unsaved: (() => void) | undefined;
    process.on("uncaughtExceptionMonitor", (err, origin) =>
      s.capture(
        err,
        origin === "unhandledRejection" ? "unhandledrejection" : "error",
      ),
    );
    // A rejection that the host handles itself never reaches the monitor above.
    // Listen beside the host, but only while the host is listening: alone, our
    // listener would stop Node from ending the process.
    const rejected = (reason: unknown) =>
      s.capture(reason, "unhandledrejection");
    const name = "unhandledRejection";
    if (process.listenerCount(name)) process.on(name, rejected);
    process.on("newListener", (event, fn) =>
      s.guard(() => {
        if (
          event === name &&
          fn !== rejected &&
          !process.listeners(name).includes(rejected)
        )
          process.on(name, rejected);
      }),
    );
    process.on("removeListener", (event) => {
      try {
        if (
          event === name &&
          process.listeners(name).every((f) => f === rejected)
        )
          process.off(name, rejected);
      } catch {}
    });
    // "exit" comes after a crash, after a host handler that logs the error and
    // calls process.exit, and after a short program that simply ends. A listener
    // here changes neither the exit code nor what is printed.
    process.on("exit", () => {
      s.guard(() => unsaved?.());
      // Windows allows 32,767 characters in one environment variable.
      s.guard(() => s.flush(last, 24000));
    });
    if (heartbeat) {
      const beat = () =>
        s.guard(() => s.record("heartbeat", "Heartbeat", "", [], interval));
      setInterval(beat, interval).unref();
      setImmediate(beat).unref();
    }
    if (o.persist) {
      const file = join(directory, o.key + ".json"),
        // Written only while the process ends. An asynchronous write of the
        // main file may still be under way then, and would cut a common file.
        final = file + ".last";
      const read = async (name: string) => {
        try {
          const saved = JSON.parse(await readFile(name, "utf8"));
          return Array.isArray(saved) ? saved : [];
        } catch {
          return [];
        }
      };
      void mkdir(directory, { recursive: true, mode: 0o700 })
        .then(async () => {
          const saved = [...(await read(file)), ...(await read(final))];
          let newest = "[]",
            pending: string | undefined,
            writing = false;
          unsaved = () => {
            if (newest !== "[]") writeFileSync(final, newest, { mode: 0o600 });
          };
          async function write() {
            if (writing) return;
            writing = true;
            try {
              while (pending !== undefined) {
                const data = pending;
                pending = undefined;
                await writeFile(file, data, { mode: 0o600 });
                await rm(final, { force: true });
              }
            } finally {
              writing = false;
            }
          }
          s.guard(() =>
            s.persist(saved.slice(-30), (q) => {
              pending = newest = JSON.stringify(q);
              void write().catch(() => {});
            }),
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
