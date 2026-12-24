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
    const post = async (
      url: string,
      body: string,
      keepalive = false,
    ): Promise<Config> => {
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
          keepalive,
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
      (url, body) => post(url, body),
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
    // An address without its query, as the place where a request failed. A
    // data: address is content, not a place, and stays out.
    const where = (url: unknown) => {
      const text = url instanceof URL ? url.href : url;
      if (typeof text !== "string" || text.length > 2048) return "";
      const u = new URL(text, document.baseURI);
      return /^http/.test(u.protocol) ? u.pathname.slice(0, 400) : "";
    };
    const at = (file: string, fn = "") => [
      { file, fn, line: 0, col: 0, in_app: true },
    ];
    // Failures already reported by the fetch wrapper. The same object comes
    // back as an unhandled rejection when the host does not catch it.
    const reported = new WeakSet<object>();
    let visit = 0;
    on(window, "error", (e) => {
      if (e.target === window) s.capture(e.error || e.message);
      else if (/^(SCRIPT|IMG|LINK)$/.test(e.target?.tagName) && s.budget())
        s.record(
          "resource",
          e.target.tagName,
          "resource load failed",
          at(where(e.target.src || e.target.href)),
        );
    });
    on(window, "unhandledrejection", (e) => {
      if (!reported.has(e.reason)) s.capture(e.reason, "unhandledrejection");
    });
    on(document, "click", (e) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      // A form with a field named "id" or "getAttribute" hides its own
      // properties behind that field. Ask the platform, not the element.
      const attribute = (name: string) =>
        Element.prototype.getAttribute.call(t, name)?.slice(0, 64) || "";
      s.crumb("click", "click", {
        tag: t.localName.slice?.(0, 32) || "form",
        id: attribute("id"),
        role: attribute("role"),
        name: attribute("data-vigla-name"),
      });
    });
    on(document, "visibilitychange", () =>
      s.crumb("lifecycle", document.visibilityState),
    );
    // A page may have 64 kB of keepalive data under way, and the host's own
    // sendBeacon and fetch share that. Ordinary sends therefore never use it,
    // and the last one takes a small part. sendBeacon itself is not an option:
    // with a no-referrer policy Firefox and Safari send "Origin: null", which
    // the collector has to refuse.
    on(window, "pagehide", () => {
      visit++;
      s.flush((url, body) => post(url, body, true), 12000);
    });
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
      path: string,
      began: number,
      status: number,
    ) {
      s.crumb("net", "request", {
        path,
        method: method.slice(0, 12),
        status: String(status),
        duration: String(Math.max(0, Date.now() - began)),
      });
      const report = () => {
        if (s.budget())
          s.record(
            "http",
            "HTTP",
            status ? "server " + status : "network failed",
            at(path, method.slice(0, 12)),
          );
      };
      if (status >= 500) report();
      else if (!status) {
        // Leaving a page cuts its open requests, and Firefox and Safari report
        // that as a failure before the page is gone. Wait and see.
        const now = visit;
        setTimeout(
          () =>
            run(() => {
              if (now === visit) report();
            }),
          250,
        );
      }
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
                where(u instanceof Request ? u.url : u),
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
              run(() => {
                // A request that the host cancelled is not a failure.
                if (err instanceof DOMException && err.name === "AbortError")
                  return;
                if (err instanceof Object) reported.add(err);
                done(0);
              });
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
        tracked = new WeakMap<XMLHttpRequest, (e: Event) => void>();
      proto.open = function (this: XMLHttpRequest, ...args: any[]) {
        const result = Reflect.apply(open, this, args);
        run(() => {
          const start = Date.now();
          const events = ["load", "error", "timeout", "abort"];
          const previous = tracked.get(this);
          if (previous)
            for (const k of events) this.removeEventListener(k, previous);
          const method =
            typeof args[0] === "string" ? args[0].slice(0, 12) : "GET";
          let path = "";
          run(() => {
            path = where(args[1]);
          });
          const listener = (e: Event) =>
            run(() => {
              if (e.type !== "abort") network(method, path, start, this.status);
            });
          tracked.set(this, listener);
          for (const k of events)
            this.addEventListener(k, listener, { once: true });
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
