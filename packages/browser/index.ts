import {
  options,
  session,
  type Options,
  type Config,
} from "../core/session.js";
import { type EventV1 } from "../core/index.js";
declare const TEST: boolean;
let current: ReturnType<typeof session> | undefined;
let warned = false;
export function disable() {
  try {
    current?.disable();
  } catch {}
}
export function capture(error: unknown) {
  try {
    current?.capture(error);
  } catch {}
}
export function check(name: string, fn: () => unknown) {
  try {
    current?.check(name, fn);
  } catch {}
}
export function init(input: Options) {
  try {
    if (current) return;
    const o = options(input);
    if (
      !window.crypto?.randomUUID ||
      !window.fetch ||
      !window.AbortController ||
      !window.TextEncoder ||
      !window.TextDecoder ||
      !window.ReadableStream ||
      !window.XMLHttpRequest
    )
      return;
    const raw = window.fetch;
    const post = async (url: string, body: string): Promise<Config> => {
      const ac = new AbortController();
      const tid = setTimeout(() => {
        try {
          ac.abort();
        } catch {}
      }, 3000);
      try {
        const r = await raw.call(window, url, {
          method: "POST",
          body,
          signal: ac.signal,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
          keepalive: true,
        });
        if (!r.ok || !r.body || Number(r.headers.get("content-length")) > 1024)
          throw Error();
        const reader = r.body.getReader(),
          dec = new TextDecoder();
        let text = "",
          n = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return JSON.parse(text);
          if ((n += value.byteLength) > 1024) throw Error();
          text += dec.decode(value);
        }
      } finally {
        clearTimeout(tid);
        ac.abort();
      }
    };
    const ua = navigator.userAgent.slice(0, 512);
    const agent = (pattern: RegExp) => {
      const m = ua.match(pattern);
      return m ? m[1] + " " + m[2] : "Other";
    };
    let inject = false;
    const s = (current = session(
      o,
      "browser",
      () => {
        if (typeof TEST !== "undefined" && TEST && inject) {
          inject = false;
          throw Error();
        }
        return {
          path: location.pathname,
          language: navigator.language,
          viewport:
            innerWidth < 600 ? "small" : innerWidth < 1000 ? "medium" : "large",
          device: /Mobile|Android/.test(ua) ? "mobile" : "desktop",
          browser: /Edg/.test(ua)
            ? agent(/(Edg)\/(\d+)/)
            : agent(/(Chrome|Firefox|Version)\/(\d+)/).replace(
                "Version",
                "Safari",
              ),
          os: agent(/(Android|OS|Windows NT|Mac OS X)[ /](\d+)/)
            .replace("Windows NT", "Windows")
            .replace("Mac OS X", "macOS")
            .replace(/^OS /, "iOS "),
          online: navigator.onLine,
        };
      },
      post,
      (f, n) => setTimeout(f, n),
    ));
    const run = s.guard;
    if (typeof TEST !== "undefined" && TEST)
      Object.assign(window, {
        stats: s.stats,
        fault: () => {
          inject = true;
          s.capture(Error());
        },
      });
    function on(target: EventTarget, key: string, f: (e: any) => void) {
      target.addEventListener(key, (e) => run(() => f(e)), true);
    }
    on(window, "error", (e) => {
      if (e.target === window) s.capture(e.error || e.message);
      else if (/^(SCRIPT|IMG|LINK)$/.test(e.target?.tagName) && s.budget())
        s.record("resource", e.target.tagName, "resource load failed");
    });
    on(window, "unhandledrejection", (e) =>
      s.capture(e.reason, "unhandledrejection"),
    );
    on(document, "click", (e) => {
      const t = e.target;
      if (t instanceof Element)
        s.crumb("click", "click", {
          tag: t.tagName.slice(0, 32),
          id: t.id.slice(0, 64),
          role: t.getAttribute("role")?.slice(0, 64) || "",
          name: t.getAttribute("data-vigla-name")?.slice(0, 64) || "",
        });
    });
    on(document, "visibilitychange", () =>
      s.crumb("lifecycle", document.visibilityState),
    );
    on(window, "pagehide", () =>
      s.flush(
        document
          .querySelector("meta[name=referrer]")
          ?.getAttribute("content") === "no-referrer" &&
          o.endpoint !== location.origin
          ? (url, b) => navigator.sendBeacon(url, b)
          : undefined,
      ),
    );
    const nav = () =>
      s.crumb("nav", "page", { path: location.pathname.slice(0, 400) });
    nav();
    for (const k of ["popstate", "hashchange"]) on(window, k, nav);
    for (const k of ["pushState", "replaceState"] as const)
      run(() => {
        const fn = history[k];
        history[k] = function (...args) {
          const result = fn.apply(this, args);
          run(nav);
          return result;
        };
      });
    const original = console.error;
    run(() => {
      console.error = function (...args) {
        run(() => s.crumb("console", "error"));
        return original.apply(this, args);
      };
    });
    function network(
      method: string,
      url: string,
      began: number,
      status: number,
    ) {
      const path =
        typeof url === "string" && url.length <= 2048
          ? new URL(url, location.origin).pathname.slice(0, 400)
          : "";
      s.crumb("net", "request", {
        path,
        method: method.slice(0, 12),
        status: String(status),
        duration: String(Math.max(0, Date.now() - began)),
      });
      if ((status === 0 || status >= 500) && s.budget())
        s.record(
          "http",
          "HTTP",
          status ? "server " + status : "network failed",
        );
    }
    run(() => {
      window.fetch = function (...args) {
        const promise = raw.apply(this, args);
        let result = promise;
        run(() => {
          const start = Date.now();
          const done = (status: number) =>
            run(() => {
              const [u, opt] = args;
              const method =
                opt && Object.getOwnPropertyDescriptor(opt, "method")?.value;
              network(
                typeof method === "string"
                  ? method
                  : u instanceof Request
                    ? u.method
                    : "GET",
                typeof u === "string"
                  ? u
                  : u instanceof Request
                    ? u.url
                    : u instanceof URL
                      ? u.pathname
                      : "",
                start,
                status,
              );
            });
          result = Promise.prototype.then.call(
            promise,
            (r: Response) => {
              run(() => done(r.status));
              return r;
            },
            (err: unknown) => {
              done(0);
              throw err;
            },
          ) as Promise<Response>;
        });
        return result;
      };
    });
    run(() => {
      const proto = XMLHttpRequest.prototype,
        open = proto.open,
        tracked = new WeakMap<XMLHttpRequest, () => void>();
      proto.open = function (this: XMLHttpRequest, ...args: any[]) {
        const result = Reflect.apply(open, this, args);
        run(() => {
          const start = Date.now();
          const previous = tracked.get(this);
          if (previous) this.removeEventListener("loadend", previous);
          const method =
            typeof args[0] === "string" ? args[0].slice(0, 12) : "GET";
          const path =
            typeof args[1] === "string"
              ? args[1].split(/[?#]/, 1)[0].slice(0, 400)
              : "";
          const listener = () =>
            run(() => network(method, path, start, this.status));
          tracked.set(this, listener);
          this.addEventListener("loadend", listener, { once: true });
        });
        return result;
      } as typeof open;
    });
    if (o.persist)
      run(() => {
        const db = indexedDB.open("vigla-" + o.key);
        db.onupgradeneeded = () =>
          run(() => {
            db.result.createObjectStore("events");
          });
        db.onsuccess = () =>
          run(() => {
            const table = () =>
              db.result
                .transaction("events", "readwrite")
                .objectStore("events");
            let saving = false,
              pending: EventV1[] | undefined;
            const drain = () => {
              if (saving || !pending) return;
              const req = table().put(pending, 1);
              pending = undefined;
              saving = true;
              req.onsuccess = () => {
                try {
                  saving = false;
                  drain();
                } catch {}
              };
              req.onerror = () => {
                saving = false;
              };
            };
            const load = table().get(1);
            load.onsuccess = () =>
              run(() => {
                const events = load.result;
                s.persist(
                  Array.isArray(events) ? events.slice(-30) : [],
                  (q: EventV1[]) => {
                    pending = q;
                    drain();
                  },
                );
              });
          });
      });
  } catch {
    try {
      if (!warned && input?.env === "development") {
        warned = true;
        console.warn("Invalid recorder configuration");
      }
    } catch {}
  }
}
