import {
  valid,
  clean,
  fit,
  fingerprint,
  bytes,
  type EventV1,
  type Kind,
  type Crumb,
  type Frame,
} from "./index.js";
export interface Options {
  key: string;
  endpoint: string;
  release: string;
  env: string;
  route?: string;
  persist?: boolean;
  messages?: boolean;
}
export type Config = {
  enabled: boolean;
  sample_rate: number;
  max_per_minute: number;
};
export type Delivery = (url: string, body: string) => Promise<Config>;
type Clock = (f: () => void, delay: number) => void;
export function options(o: Options): Options {
  const {
    key,
    endpoint,
    env,
    release,
    route = "",
    persist = false,
    messages = false,
  } = o;
  if (
    typeof key !== "string" ||
    !/^[-\w]{43}$/.test(key) ||
    typeof endpoint !== "string" ||
    endpoint.length > 2048 ||
    ![env, release, route].every(
      (x) => typeof x === "string" && x.length <= 64,
    ) ||
    !env ||
    !release ||
    typeof persist !== "boolean" ||
    typeof messages !== "boolean"
  )
    throw Error();
  const u = new URL(endpoint);
  if (
    !/^https?:/.test(u.protocol) ||
    u.origin !== endpoint ||
    (u.protocol !== "https:" &&
      !["127.0.0.1", "localhost", "[::1]"].includes(u.hostname))
  )
    throw Error();
  return { key, endpoint, env, release, route, persist, messages };
}
// Data properties only, so that no getter of the host runs. A Proxy can still
// throw from its traps. The failure itself must be reported all the same.
function value(err: unknown, key: string): unknown {
  try {
    if (err && typeof err === "object")
      return Object.getOwnPropertyDescriptor(err, key)?.value;
  } catch {}
}
function field(err: unknown, key: string) {
  const v = value(err, key);
  return typeof v === "string" ? v.slice(0, 512) : "";
}
function prototype(err: unknown) {
  try {
    if (err && typeof err === "object") return Object.getPrototypeOf(err);
  } catch {}
}
// V8:      at async Order.pay (file:///srv/a.js:3:9)   at C:\\my app\\a.js:3:9
// Others:  pay@https://host/a.js:3:9                   @https://host/a.js:3:9
const place =
  "((?:https?|file):\\/\\/.+?|\\/.+?|[A-Za-z]:[\\\\/].+?):(\\d{1,9}):(\\d{1,9})";
const v8 = new RegExp(
  "^\\s*at (?:async )?(?:(.{1,160}?) \\()?" + place + "\\)?$",
);
const others = new RegExp("^(?:([^@]{0,160})@)?" + place + "$");
function frame(line: string): Frame | undefined {
  const m = line.length < 1024 && (line.match(v8) || line.match(others));
  if (m && !m[2].includes("<anonymous>"))
    return {
      fn: (m[1] || "").replace(/^async[ *]|\/?<$/g, ""),
      file: m[2].replace(/^https?:\/\/[^/]+|^file:\/\/(?=\/)/, ""),
      line: +m[3],
      col: +m[4],
      in_app: !m[2].includes("node_modules"),
    };
}
export function describe(err: unknown) {
  let name = field(err, "name") || field(prototype(err), "name") || "Error";
  let message =
    typeof err === "string"
      ? err.slice(0, 512)
      : [
          field(err, "message"),
          field(err, "code"),
          // Node says only "fetch failed". The reason is one level down.
          field(value(err, "cause"), "code"),
        ].join(" ");
  const frames: Frame[] = [];
  try {
    // A DOMException (storage full, permission refused, timeout) keeps its name
    // and message behind getters of the platform itself, not of the host.
    if (typeof DOMException !== "undefined" && err instanceof DOMException) {
      name = err.name;
      message = err.message.slice(0, 512);
    }
    if (err instanceof Error) {
      const stack = err.stack;
      if (typeof stack === "string")
        for (const line of stack.slice(0, 8192).split("\n").slice(0, 20)) {
          const f = frame(line);
          if (f) frames.push(f);
        }
    }
  } catch {}
  return { name, message, frames };
}
export function session(
  o: Options,
  platform: EventV1["platform"],
  context: () => Partial<EventV1["context"]>,
  send: Delivery,
  timer: Clock,
  uuid: () => string = () => crypto.randomUUID(),
) {
  const id = uuid(),
    start = Date.now(),
    crumbs: Crumb[] = [],
    seen = new Map<string, number>(),
    sent: number[] = [];
  let queue: EventV1[] = [],
    disabled = false,
    busy = false,
    pending = false,
    rate = 1,
    max = 30,
    delay = 1000,
    next = 0,
    faults = 0,
    work = 0,
    reset = 0,
    dropped = 0;
  let save: ((events: EventV1[]) => void) | undefined;
  function snapshot() {
    if (save)
      save(
        queue.map((e) => ({ ...e, context: { ...e.context, session: "" } })),
      );
  }
  function guard(fn: () => void) {
    try {
      if (!disabled) fn();
    } catch {
      if (!faults++)
        try {
          record("sdk_error", "RecorderError", "error");
        } catch {}
    }
  }
  function disable() {
    disabled = true;
    queue = [];
    crumbs.length = 0;
    try {
      save?.([]);
    } catch {}
  }
  function schedule() {
    if (pending || disabled || busy || !queue.length || !max) return;
    pending = true;
    timer(
      () =>
        guard(() => {
          pending = false;
          flush();
        }),
      Math.max(30, Math.ceil(next - Date.now())),
    );
  }
  // "last" is the final chance before the page or the process is gone. It does
  // not wait for a request in progress or for the backoff, because there is no
  // later. The newest events go first, up to "cap" bytes. The collector drops
  // an event that also arrived by the ordinary way, by its id.
  function flush(last?: Delivery, cap = 60000) {
    const now = Date.now();
    if (disabled || !queue.length || !max || (!last && busy)) return;
    if (!last && now < next) {
      schedule();
      return;
    }
    while (sent.length && sent[0] <= now - 60000) sent.shift();
    if (sent.length >= max) {
      next = sent[0] + 60001;
      schedule();
      return;
    }
    const batch: EventV1[] = [];
    let size = 0;
    const heartbeat = !last && queue[0].type === "heartbeat";
    for (const e of last ? [...queue].reverse() : queue) {
      if (last && e.type === "heartbeat") continue;
      if (
        batch.length >= Math.min(20, max - sent.length) ||
        (e.type === "heartbeat") !== heartbeat ||
        ((size += bytes(e)) > cap && (!last || batch.length))
      )
        break;
      batch.push(e);
    }
    if (!batch.length) return;
    const url = o.endpoint + "/api/v1/" + (heartbeat ? "heartbeat" : "ingest");
    const body = JSON.stringify({ key: o.key, events: batch });
    for (const _ of batch) sent.push(now);
    const remove = () => {
      queue = queue.filter((x) => !batch.includes(x));
      snapshot();
    };
    busy = true;
    const finish = (config?: Config) =>
      guard(() => {
        busy = false;
        if (config?.enabled === false) {
          disable();
          return;
        }
        if (
          config &&
          typeof config.enabled === "boolean" &&
          Number.isFinite(config.sample_rate) &&
          Number.isInteger(config.max_per_minute)
        ) {
          rate = Math.max(0, Math.min(1, config.sample_rate));
          max = Math.min(30, Math.max(0, config.max_per_minute));
          delay = 1000;
          next = 0;
          remove();
        } else {
          next = Date.now() + Math.min(300000, delay * (1 + Math.random()));
          delay = Math.min(300000, delay * 2);
        }
        schedule();
      });
    try {
      (last || send)(url, body).then(finish, () => finish());
    } catch {
      finish();
    }
  }
  function record(
    type: Kind,
    name: string,
    message: string,
    frames: Frame[] = [],
    interval?: number,
  ) {
    const ts = Date.now();
    if (disabled || !max || Math.random() >= rate) return;
    const e = fit(
      clean(
        {
          v: 1,
          event_id: uuid(),
          ts,
          type,
          platform,
          env: o.env,
          release: o.release,
          sdk: { name: platform, version: "1.0.0" },
          error: { name, message, frames },
          breadcrumbs: crumbs,
          context: {
            age: Math.max(0, Math.floor((ts - start) / 1000)),
            session: id,
            path: "",
            route: o.route || "",
            language: "",
            viewport: "",
            device: "",
            os: "",
            browser: "",
            online: true,
            ...context(),
          },
          ...(interval ? { interval } : {}),
        },
        o.messages,
      ),
    );
    if (type === "heartbeat") {
      // One waiting heartbeat says as much as thirty. During a long outage they
      // would otherwise push every recorded failure out of the queue.
      queue = queue.filter((x) => x.type !== "heartbeat");
    } else {
      const fp = fingerprint(e),
        count = seen.get(fp) || 0;
      if (count >= 3 || (!count && seen.size >= 512)) {
        dropped++;
        return;
      }
      seen.set(fp, count + 1);
    }
    queue.push(e);
    if (queue.length > 30) queue.shift();
    schedule();
    snapshot();
  }
  function budget() {
    const now = Date.now();
    if (now >= reset) {
      work = 0;
      reset = now + 1000;
    }
    if (work++ < 60) return true;
    dropped++;
    return false;
  }
  function capture(err: unknown, type: Kind = "error") {
    guard(() => {
      if (!budget()) return;
      const { name, message, frames } = describe(err);
      record(type, name, message, frames);
    });
  }
  function check(name: string, fn: () => unknown) {
    guard(() => {
      const fail = () =>
        guard(() => {
          if (budget())
            record(
              "check",
              typeof name === "string" ? name : "Check",
              "check failed",
            );
        });
      try {
        const x = fn();
        if (x === false) fail();
        else if (typeof (x as PromiseLike<unknown>)?.then === "function")
          (x as PromiseLike<unknown>).then((v) => {
            if (v === false) fail();
          }, fail);
      } catch {
        fail();
      }
    });
  }
  function crumb(cat: Crumb["cat"], msg: string, data: Crumb["data"] = {}) {
    crumbs.push({ ts: Date.now(), cat, msg, data });
    if (crumbs.length > 30) crumbs.shift();
  }
  return {
    guard,
    disable,
    check,
    record,
    capture,
    crumb,
    budget,
    flush,
    persist(load: EventV1[], write: typeof save) {
      save = write;
      queue = [
        ...load
          .map((e) => ({ ...e, context: { ...e?.context, session: id } }))
          .filter(valid)
          .map((e) => fit(clean(e, o.messages))),
        ...queue,
      ].slice(-30);
      snapshot();
      schedule();
    },
    stats: () => ({
      queue: queue.length,
      crumbs: crumbs.length,
      seen: seen.size,
      dropped,
      faults,
      sent: sent.length,
      disabled,
    }),
  };
}
